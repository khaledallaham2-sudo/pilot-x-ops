// Security tests for Stage C — API key issuance, hashing, parsing, verification.
import { describe, it, expect, beforeAll } from "vitest";

beforeAll(() => {
  if (!process.env.API_KEY_PEPPER) {
    // Tests hash secrets — a deterministic dev pepper is safe because these
    // tests never touch the database.
    process.env.API_KEY_PEPPER = "test-pepper-do-not-use-in-production-XXXXXXXX";
  }
});

async function mod() {
  return await import("../../src/lib/api-keys/api-keys.server");
}

describe("api-keys: key format", () => {
  it("generates a well-formed key with prefix + secret", async () => {
    const { generateKey } = await mod();
    const g = generateKey();
    expect(g.fullKey).toMatch(/^opk_(live|test)_[0-9A-HJKMNP-TV-Z]{12}\.[0-9A-HJKMNP-TV-Z]{32}$/);
    expect(g.prefix).toMatch(/^opk_(live|test)_[0-9A-HJKMNP-TV-Z]{12}$/);
    expect(g.keyHint).toHaveLength(4);
    expect(g.keyHash).toHaveLength(64);
  });

  it("generates unique keys across calls", async () => {
    const { generateKey } = await mod();
    const set = new Set<string>();
    for (let i = 0; i < 100; i++) set.add(generateKey().fullKey);
    expect(set.size).toBe(100);
  });

  it("prefix and hash correspond to secret via HMAC-pepper", async () => {
    const { generateKey, parseKey, hashSecret } = await mod();
    const g = generateKey();
    const parsed = parseKey(g.fullKey);
    expect(parsed).not.toBeNull();
    expect(parsed!.prefix).toBe(g.prefix);
    expect(hashSecret(parsed!.secret)).toBe(g.keyHash);
  });
});

describe("api-keys: parseKey rejects malformed inputs", () => {
  it.each([
    ["", "empty"],
    [null, "null"],
    [undefined, "undefined"],
    ["opk_live_ABCDEFGHJKMN", "no dot separator"],
    ["opk_live_ABCDEFGHJKMN.SHORT", "secret too short"],
    ["opk_live_abcd.efgh", "wrong lengths"],
    ["hello world", "not a key"],
    ["opk_prod_ABCDEFGHJKMN.SHORTSHORTSHORTSHORTSHORTSHORT12", "unknown env"],
    ["opk_live_lowercase12.abcdefghijklmnopqrstuvwxyz012345", "lowercase not allowed"],
    ["opk_live_ABCDEFGHJKMN.ABCDEFGHJKMN01234567IL89123456AA", "contains I/L (not crockford)"],
    ["x".repeat(300), "too long overall"],
  ])("rejects %s (%s)", async (raw, _label) => {
    const { parseKey } = await mod();
    expect(parseKey(raw as any)).toBeNull();
  });
});

describe("api-keys: hash is deterministic + pepper-dependent", () => {
  it("same secret hashes identically", async () => {
    const { hashSecret } = await mod();
    expect(hashSecret("hello")).toBe(hashSecret("hello"));
  });

  it("changing the pepper changes the hash", async () => {
    const { hashSecret } = await mod();
    const before = hashSecret("hello");
    const original = process.env.API_KEY_PEPPER;
    process.env.API_KEY_PEPPER = "different-pepper-value-XXXXXXXXXXXX";
    try {
      expect(hashSecret("hello")).not.toBe(before);
    } finally {
      process.env.API_KEY_PEPPER = original;
    }
  });

  it("throws when pepper is missing or too short", async () => {
    const { hashSecret } = await mod();
    const original = process.env.API_KEY_PEPPER;
    process.env.API_KEY_PEPPER = "";
    try {
      expect(() => hashSecret("x")).toThrow(/API_KEY_PEPPER/);
    } finally {
      process.env.API_KEY_PEPPER = original;
    }
  });
});

describe("api-keys: constant-time comparison", () => {
  it("returns true for equal hex", async () => {
    const { safeEqualHex } = await mod();
    expect(safeEqualHex("deadbeef", "deadbeef")).toBe(true);
  });
  it("returns false for different values of same length", async () => {
    const { safeEqualHex } = await mod();
    expect(safeEqualHex("deadbeef", "beefdead")).toBe(false);
  });
  it("returns false for different lengths (no throw)", async () => {
    const { safeEqualHex } = await mod();
    expect(safeEqualHex("dead", "deadbeef")).toBe(false);
  });
  it("returns false for empty inputs", async () => {
    const { safeEqualHex } = await mod();
    expect(safeEqualHex("", "")).toBe(false);
  });
});

describe("api-keys: scope validation", () => {
  it("normalizes and de-dupes scopes, dropping unknowns", async () => {
    const { normalizeScopes } = await import("../../src/lib/api-keys/scopes");
    const out = normalizeScopes([
      "conversations:read",
      "conversations:read",
      "bogus:scope",
      "  tickets:write  ",
      42 as any,
      null as any,
    ]);
    expect(out.sort()).toEqual(["conversations:read", "tickets:write"].sort());
  });

  it("returns empty for non-arrays", async () => {
    const { normalizeScopes } = await import("../../src/lib/api-keys/scopes");
    expect(normalizeScopes("conversations:read" as any)).toEqual([]);
    expect(normalizeScopes(null)).toEqual([]);
    expect(normalizeScopes(undefined)).toEqual([]);
  });
});
