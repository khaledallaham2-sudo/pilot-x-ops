/**
 * Stage C hardening — integration & authorization tests.
 *
 * These tests drive the real authentication helper and the real
 * authorization helpers with an in-memory fake DB so we can cover the full
 * credential lifecycle hermetically. They complement (do not replace) the
 * primitive tests in api-keys.test.ts.
 */
import { describe, test, expect, beforeAll } from "bun:test";

beforeAll(() => {
  if (!process.env.API_KEY_PEPPER) {
    process.env.API_KEY_PEPPER = "test-pepper-do-not-use-in-production-XXXXXXXX";
  }
});

// Lazy loaders so tests can flip env before imports.
async function auth() { return await import("../../src/lib/api-keys/authenticate.server"); }
async function keys() { return await import("../../src/lib/api-keys/api-keys.server"); }
async function scopes() { return await import("../../src/lib/api-keys/scopes"); }
async function authz() { return await import("../../src/lib/api-keys/authorize.server"); }

// ---------------------------------------------------------------------------
// FakeDb: minimal subset of the Supabase client used by authenticateApiKey.
// ---------------------------------------------------------------------------
interface FakeState {
  api_keys: any[];
  api_key_credentials: any[];
  failures: Map<string, number>;
  lastUsedBumps: string[];
}
function makeFakeDb(seed: Partial<FakeState> = {}): { db: any; state: FakeState } {
  const state: FakeState = {
    api_keys: seed.api_keys ?? [],
    api_key_credentials: seed.api_key_credentials ?? [],
    failures: seed.failures ?? new Map(),
    lastUsedBumps: seed.lastUsedBumps ?? [],
  };
  const db = {
    from(table: string) {
      const rows: any[] = (state as any)[table] ?? [];
      let filtered = rows.slice();
      const chain: any = {
        select(_cols: string) { return chain; },
        eq(col: string, val: unknown) {
          filtered = filtered.filter((r) => r[col] === val);
          return chain;
        },
        async maybeSingle() { return { data: filtered[0] ?? null, error: null }; },
      };
      return chain;
    },
    async rpc(fn: string, args: Record<string, unknown>) {
      if (fn === "api_key_auth_failure_bump") {
        const b = String(args._bucket);
        const n = (state.failures.get(b) ?? 0) + 1;
        state.failures.set(b, n);
        return { data: n, error: null };
      }
      if (fn === "api_key_touch_last_used") {
        state.lastUsedBumps.push(String(args._id));
        return { data: null, error: null };
      }
      return { data: null, error: null };
    },
  };
  return { db, state };
}

async function seedValidKey(orgId = "org-A", scopeList: string[] = ["customers:read"]) {
  const { generateKey } = await keys();
  const g = generateKey();
  const keyId = crypto.randomUUID();
  const meta = {
    id: keyId,
    organization_id: orgId,
    scopes: scopeList,
    status: "active",
    expires_at: null,
    key_prefix: g.prefix,
  };
  const cred = { api_key_id: keyId, key_hash: g.keyHash };
  return { g, meta, cred, keyId };
}

function req(headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/x", { headers });
}

// ===========================================================================
// 1. AUTHENTICATION INTEGRATION
// ===========================================================================
describe("authenticateApiKey — credential lifecycle", () => {
  test("valid key authenticates and returns correct org + scopes", async () => {
    const { authenticateApiKey } = await auth();
    const s = await seedValidKey("org-A", ["customers:read", "tickets:read"]);
    const { db } = makeFakeDb({ api_keys: [s.meta], api_key_credentials: [s.cred] });
    const r = await authenticateApiKey(req({ authorization: `Bearer ${s.g.fullKey}` }), "customers:read", { db });
    expect(r.ok).toBe(true);
    if (!r.ok) throw new Error();
    expect(r.key.organizationId).toBe("org-A");
    expect(r.key.keyId).toBe(s.keyId);
    expect(r.key.keyPrefix).toBe(s.g.prefix);
    expect(r.key.scopes.sort()).toEqual(["customers:read", "tickets:read"].sort());
    // No secret/hash surface anywhere on the returned key.
    for (const k of Object.keys(r.key)) {
      expect(k).not.toMatch(/hash|secret|pepper|credential/i);
    }
  });

  test("missing credentials → 401 missing", async () => {
    const { authenticateApiKey } = await auth();
    const { db } = makeFakeDb();
    const r = await authenticateApiKey(req(), "customers:read", { db });
    expect(r).toEqual({ ok: false, status: 401, code: "missing" });
  });

  test("malformed key → 401 malformed", async () => {
    const { authenticateApiKey } = await auth();
    const { db } = makeFakeDb();
    const r = await authenticateApiKey(req({ authorization: "Bearer garbage" }), "customers:read", { db });
    expect(r.ok).toBe(false);
    if (r.ok) throw new Error();
    expect(r.status).toBe(401);
    expect(r.code).toBe("malformed");
  });

  test("unknown prefix → 401 not_found (generic 401 shape)", async () => {
    const { authenticateApiKey } = await auth();
    const { generateKey } = await keys();
    const stranger = generateKey();
    const { db } = makeFakeDb();
    const r = await authenticateApiKey(req({ authorization: `Bearer ${stranger.fullKey}` }), "customers:read", { db });
    expect(r.ok).toBe(false);
    if (r.ok) throw new Error();
    expect(r.status).toBe(401);
  });

  test("correct prefix but wrong secret → 401 invalid", async () => {
    const { authenticateApiKey } = await auth();
    const { generateKey } = await keys();
    const s = await seedValidKey();
    // Swap secret portion with a different valid-shape secret.
    const decoy = generateKey();
    const forged = `${s.g.prefix}.${decoy.fullKey.split(".")[1]}`;
    const { db } = makeFakeDb({ api_keys: [s.meta], api_key_credentials: [s.cred] });
    const r = await authenticateApiKey(req({ authorization: `Bearer ${forged}` }), "customers:read", { db });
    expect(r.ok).toBe(false);
    if (r.ok) throw new Error();
    expect(r.code).toBe("invalid");
  });

  test("tampered secret (one-char flip) → 401 invalid", async () => {
    const { authenticateApiKey } = await auth();
    const s = await seedValidKey();
    const [pfx, sec] = s.g.fullKey.split(".");
    const flip = sec[0] === "0" ? "1" : "0";
    const tampered = `${pfx}.${flip}${sec.slice(1)}`;
    const { db } = makeFakeDb({ api_keys: [s.meta], api_key_credentials: [s.cred] });
    const r = await authenticateApiKey(req({ authorization: `Bearer ${tampered}` }), "customers:read", { db });
    expect(r.ok).toBe(false);
  });

  test("revoked key → 401 revoked", async () => {
    const { authenticateApiKey } = await auth();
    const s = await seedValidKey();
    const meta = { ...s.meta, status: "revoked" };
    const { db } = makeFakeDb({ api_keys: [meta], api_key_credentials: [s.cred] });
    const r = await authenticateApiKey(req({ authorization: `Bearer ${s.g.fullKey}` }), "customers:read", { db });
    expect(r).toEqual({ ok: false, status: 401, code: "revoked" });
  });

  test("expired key → 401 expired (uses server clock, not client)", async () => {
    const { authenticateApiKey } = await auth();
    const s = await seedValidKey();
    const meta = { ...s.meta, expires_at: new Date(Date.now() - 1000).toISOString() };
    const { db } = makeFakeDb({ api_keys: [meta], api_key_credentials: [s.cred] });
    // Even if attacker rewinds "client clock" the helper uses injected now()
    // (or Date.now on the server). Prove server clock authority:
    const r = await authenticateApiKey(req({ authorization: `Bearer ${s.g.fullKey}` }), "customers:read",
      { db, now: () => new Date("2999-01-01").getTime() });
    expect(r).toEqual({ ok: false, status: 401, code: "expired" });
  });

  test("credential row missing (post-revoke race) → 401 invalid, not authenticate on prefix alone", async () => {
    const { authenticateApiKey } = await auth();
    const s = await seedValidKey();
    const { db } = makeFakeDb({ api_keys: [s.meta], api_key_credentials: [] });
    const r = await authenticateApiKey(req({ authorization: `Bearer ${s.g.fullKey}` }), "customers:read", { db });
    expect(r.ok).toBe(false);
    if (r.ok) throw new Error();
    expect(r.code).toBe("invalid");
  });

  test("metadata row missing → 401 not_found", async () => {
    const { authenticateApiKey } = await auth();
    const s = await seedValidKey();
    const { db } = makeFakeDb({ api_keys: [], api_key_credentials: [s.cred] });
    const r = await authenticateApiKey(req({ authorization: `Bearer ${s.g.fullKey}` }), "customers:read", { db });
    expect(r.ok).toBe(false);
  });

  test("expiration boundary — 1ms before vs after now()", async () => {
    const { authenticateApiKey } = await auth();
    const s = await seedValidKey();
    const T = new Date("2030-01-01T00:00:00Z").getTime();
    const meta = { ...s.meta, expires_at: new Date(T).toISOString() };
    const { db: dbBefore } = makeFakeDb({ api_keys: [meta], api_key_credentials: [s.cred] });
    const { db: dbAfter } = makeFakeDb({ api_keys: [meta], api_key_credentials: [s.cred] });
    const rBefore = await authenticateApiKey(req({ authorization: `Bearer ${s.g.fullKey}` }), "customers:read",
      { db: dbBefore, now: () => T - 1 });
    const rAfter = await authenticateApiKey(req({ authorization: `Bearer ${s.g.fullKey}` }), "customers:read",
      { db: dbAfter, now: () => T + 1 });
    expect(rBefore.ok).toBe(true);
    expect(rAfter.ok).toBe(false);
  });

  test("no secret material returned in any error shape", async () => {
    const { authenticateApiKey } = await auth();
    const s = await seedValidKey();
    const { db } = makeFakeDb({ api_keys: [s.meta], api_key_credentials: [s.cred] });
    const good = await authenticateApiKey(req({ authorization: `Bearer ${s.g.fullKey}` }), "customers:read", { db });
    const asJson = JSON.stringify(good);
    expect(asJson).not.toContain("key_hash");
    expect(asJson).not.toContain(s.g.fullKey.split(".")[1]); // secret portion
    expect(asJson).not.toContain(s.cred.key_hash);
    expect(asJson).not.toContain("pepper");
  });
});

// ===========================================================================
// 2. ORGANIZATION AUTHORITY (immutable per-request)
// ===========================================================================
describe("Stage D authority: organization identity is immutable", () => {
  test("assertBodyOrgMatchesAuth accepts matching or absent org fields", async () => {
    const { assertBodyOrgMatchesAuth } = await auth();
    const key = { keyId: "k", organizationId: "org-A", scopes: [], keyPrefix: "opk_test_XXXXXXXXXXXX" };
    expect(() => assertBodyOrgMatchesAuth({}, key as any)).not.toThrow();
    expect(() => assertBodyOrgMatchesAuth({ organization_id: "org-A" }, key as any)).not.toThrow();
    expect(() => assertBodyOrgMatchesAuth({ workspace_id: "org-A" }, key as any)).not.toThrow();
  });

  test("assertBodyOrgMatchesAuth rejects a body claiming a different org", async () => {
    const { assertBodyOrgMatchesAuth } = await auth();
    const key = { keyId: "k", organizationId: "org-A", scopes: [], keyPrefix: "opk_test_XXXXXXXXXXXX" };
    for (const field of ["organization_id", "org_id", "workspace_id"]) {
      expect(() => assertBodyOrgMatchesAuth({ [field]: "org-B" }, key as any)).toThrow(/organization/i);
    }
  });

  test("authenticateApiKey never reads org from request headers or body", async () => {
    const { authenticateApiKey } = await auth();
    const s = await seedValidKey("org-A");
    const { db } = makeFakeDb({ api_keys: [s.meta], api_key_credentials: [s.cred] });
    const r = await authenticateApiKey(
      req({ authorization: `Bearer ${s.g.fullKey}`, "x-organization-id": "org-B", "x-workspace-id": "org-B" }),
      "customers:read",
      { db },
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.key.organizationId).toBe("org-A");
  });
});

// ===========================================================================
// 3. SCOPE ENFORCEMENT
// ===========================================================================
describe("scope enforcement", () => {
  test("key with customers:read passes customers:read", async () => {
    const { authenticateApiKey } = await auth();
    const s = await seedValidKey("org-A", ["customers:read"]);
    const { db } = makeFakeDb({ api_keys: [s.meta], api_key_credentials: [s.cred] });
    const r = await authenticateApiKey(req({ authorization: `Bearer ${s.g.fullKey}` }), "customers:read", { db });
    expect(r.ok).toBe(true);
  });

  test("key without customers:read → 403 insufficient_scope", async () => {
    const { authenticateApiKey } = await auth();
    const s = await seedValidKey("org-A", ["tickets:read"]);
    const { db } = makeFakeDb({ api_keys: [s.meta], api_key_credentials: [s.cred] });
    const r = await authenticateApiKey(req({ authorization: `Bearer ${s.g.fullKey}` }), "customers:read", { db });
    expect(r).toEqual({ ok: false, status: 403, code: "insufficient_scope", needed: "customers:read" });
  });

  test("read does not imply write, write does not imply read", async () => {
    const { authenticateApiKey } = await auth();
    const readOnly = await seedValidKey("org-A", ["customers:read"]);
    const writeOnly = await seedValidKey("org-A", ["customers:write"]);
    const { db: d1 } = makeFakeDb({ api_keys: [readOnly.meta], api_key_credentials: [readOnly.cred] });
    const { db: d2 } = makeFakeDb({ api_keys: [writeOnly.meta], api_key_credentials: [writeOnly.cred] });
    const r1 = await authenticateApiKey(req({ authorization: `Bearer ${readOnly.g.fullKey}` }), "customers:write", { db: d1 });
    const r2 = await authenticateApiKey(req({ authorization: `Bearer ${writeOnly.g.fullKey}` }), "customers:read", { db: d2 });
    expect(r1.ok).toBe(false);
    expect(r2.ok).toBe(false);
  });

  test("tickets:read does not grant conversations:read", async () => {
    const { authenticateApiKey } = await auth();
    const s = await seedValidKey("org-A", ["tickets:read"]);
    const { db } = makeFakeDb({ api_keys: [s.meta], api_key_credentials: [s.cred] });
    const r = await authenticateApiKey(req({ authorization: `Bearer ${s.g.fullKey}` }), "conversations:read", { db });
    expect(r.ok).toBe(false);
  });

  test("messages:write does not grant conversations:write", async () => {
    const { authenticateApiKey } = await auth();
    const s = await seedValidKey("org-A", ["messages:write"]);
    const { db } = makeFakeDb({ api_keys: [s.meta], api_key_credentials: [s.cred] });
    const r = await authenticateApiKey(req({ authorization: `Bearer ${s.g.fullKey}` }), "conversations:write", { db });
    expect(r.ok).toBe(false);
  });

  test("unknown scope requirement fails closed with 400 (never authenticates)", async () => {
    const { authenticateApiKey } = await auth();
    const s = await seedValidKey("org-A", ["customers:read"]);
    const { db, state } = makeFakeDb({ api_keys: [s.meta], api_key_credentials: [s.cred] });
    const r = await authenticateApiKey(req({ authorization: `Bearer ${s.g.fullKey}` }), "bogus:scope", { db });
    expect(r.ok).toBe(false);
    if (r.ok) throw new Error();
    expect(r.code).toBe("unknown_scope");
    // Never hit the DB — no last-used bump, no failure counter movement.
    expect(state.lastUsedBumps).toEqual([]);
    expect(state.failures.size).toBe(0);
  });

  test("revoked key cannot reach scope evaluation as authenticated", async () => {
    const { authenticateApiKey } = await auth();
    const s = await seedValidKey("org-A", ["customers:read"]);
    const meta = { ...s.meta, status: "revoked" };
    const { db } = makeFakeDb({ api_keys: [meta], api_key_credentials: [s.cred] });
    const r = await authenticateApiKey(req({ authorization: `Bearer ${s.g.fullKey}` }), "customers:read", { db });
    expect(r.ok).toBe(false);
    if (r.ok) throw new Error();
    expect(r.code).toBe("revoked");
  });
});

// ===========================================================================
// 4/5. ROLE + CREATE AUTHORIZATION
// ===========================================================================
describe("authorizeCreate — role-scoped API key creation", () => {
  test("owner and admin can create any scope, including restricted", async () => {
    const { authorizeCreate } = await authz();
    for (const role of ["owner", "admin"] as const) {
      const r = authorizeCreate({ actorRole: role, scopes: ["agents:write", "knowledge:write"] });
      expect(r.scopes.sort()).toEqual(["agents:write", "knowledge:write"].sort());
    }
  });

  test("manager can create operational scopes", async () => {
    const { authorizeCreate } = await authz();
    const r = authorizeCreate({
      actorRole: "manager",
      scopes: ["customers:read", "customers:write", "conversations:write", "tickets:write"],
    });
    expect(r.scopes.length).toBe(4);
  });

  test("manager CANNOT grant restricted scopes (agents:write, knowledge:write, webhooks:read)", async () => {
    const { authorizeCreate } = await authz();
    for (const restricted of ["agents:write", "knowledge:write", "webhooks:read"]) {
      expect(() => authorizeCreate({
        actorRole: "manager",
        scopes: ["customers:read", restricted],
      })).toThrow(/owner or admin/i);
    }
  });

  test("agent and viewer cannot create keys at all", async () => {
    const { authorizeCreate } = await authz();
    for (const role of ["agent", "viewer", "guest", null, undefined, ""]) {
      expect(() => authorizeCreate({ actorRole: role as any, scopes: ["customers:read"] })).toThrow(/insufficient role/i);
    }
  });

  test("empty / all-invalid scope list is rejected even for owner", async () => {
    const { authorizeCreate } = await authz();
    expect(() => authorizeCreate({ actorRole: "owner", scopes: [] })).toThrow(/at least one scope/i);
    expect(() => authorizeCreate({ actorRole: "owner", scopes: ["bogus"] })).toThrow(/at least one scope/i);
  });
});

// ===========================================================================
// 6. REVOCATION AUTHORIZATION
// ===========================================================================
describe("authorizeRevoke", () => {
  test("owner, admin, manager can revoke; agent + viewer cannot", async () => {
    const { authorizeRevoke } = await authz();
    for (const role of ["owner", "admin", "manager"]) {
      expect(() => authorizeRevoke(role as any)).not.toThrow();
    }
    for (const role of ["agent", "viewer", null, undefined]) {
      expect(() => authorizeRevoke(role as any)).toThrow(/insufficient role/i);
    }
  });
});

// ===========================================================================
// 7/8. UPDATE AUTHORIZATION + mass-assignment guard
// ===========================================================================
describe("authorizeUpdate — updatable fields whitelist", () => {
  test("allows name and expires_at", async () => {
    const { authorizeUpdate } = await authz();
    const r = authorizeUpdate("admin", { name: "new-name" });
    expect(r).toEqual({ name: "new-name" });
    const r2 = authorizeUpdate("admin", { expires_at: new Date(Date.now() + 3600_000).toISOString() });
    expect(r2.expires_at).toBeTruthy();
  });

  test("rejects mass-assignment of infrastructure fields", async () => {
    const { authorizeUpdate } = await authz();
    for (const field of [
      "organization_id", "created_by", "id", "key_prefix", "key_hint",
      "key_hash", "key_version", "scopes", "status", "revoked_at",
      "revoked_by", "last_used_at",
    ]) {
      expect(() => authorizeUpdate("admin", { [field]: "hacked" })).toThrow(/cannot be updated/i);
    }
  });

  test("scopes are immutable — cannot be updated post-creation (safer than mutable)", async () => {
    const { authorizeUpdate } = await authz();
    // Documented policy: to change scopes, revoke and reissue. Prevents a
    // manager from silently upgrading an operational key into a restricted
    // scope key, and forces operators to redistribute the new value.
    expect(() => authorizeUpdate("admin", { scopes: ["agents:write"] })).toThrow(/cannot be updated/i);
    expect(() => authorizeUpdate("owner", { scopes: ["agents:write"] })).toThrow(/cannot be updated/i);
  });

  test("agent/viewer cannot update", async () => {
    const { authorizeUpdate } = await authz();
    for (const role of ["agent", "viewer", null]) {
      expect(() => authorizeUpdate(role as any, { name: "x" })).toThrow(/insufficient role/i);
    }
  });

  test("expires_at rejects past dates + non-string + far-future", async () => {
    const { authorizeUpdate } = await authz();
    expect(() => authorizeUpdate("admin", { expires_at: "2000-01-01" })).toThrow(/future/i);
    expect(() => authorizeUpdate("admin", { expires_at: "not-a-date" })).toThrow();
    expect(() => authorizeUpdate("admin", { expires_at: new Date(Date.now() + 100 * 365 * 86400_000).toISOString() })).toThrow(/too far/i);
  });
});

// ===========================================================================
// 9. EXPIRATION
// ===========================================================================
describe("expiration policy", () => {
  test("no expiration works (null persists as null)", async () => {
    const { validExpiresAt } = await authz();
    expect(validExpiresAt(null)).toBeNull();
    expect(validExpiresAt("")).toBeNull();
    expect(validExpiresAt(undefined)).toBeNull();
  });

  test("future expiration returns ISO", async () => {
    const { validExpiresAt } = await authz();
    const iso = new Date(Date.now() + 3600_000).toISOString();
    expect(validExpiresAt(iso)).toBe(iso);
  });

  test("past expiration rejected", async () => {
    const { validExpiresAt } = await authz();
    expect(() => validExpiresAt("2000-01-01T00:00:00Z")).toThrow();
  });
});

// ===========================================================================
// 11. LAST-USED TRACKING
// ===========================================================================
describe("last_used_at bump policy", () => {
  test("bumped on full auth + scope success", async () => {
    const { authenticateApiKey } = await auth();
    const s = await seedValidKey("org-A", ["customers:read"]);
    const { db, state } = makeFakeDb({ api_keys: [s.meta], api_key_credentials: [s.cred] });
    await authenticateApiKey(req({ authorization: `Bearer ${s.g.fullKey}` }), "customers:read", { db });
    // Fire-and-forget bump ran (we awaited nothing but the RPC was called synchronously in fake).
    await new Promise((r) => setTimeout(r, 5));
    expect(state.lastUsedBumps).toEqual([s.keyId]);
  });

  test("NOT bumped on scope failure (403)", async () => {
    const { authenticateApiKey } = await auth();
    const s = await seedValidKey("org-A", ["tickets:read"]);
    const { db, state } = makeFakeDb({ api_keys: [s.meta], api_key_credentials: [s.cred] });
    await authenticateApiKey(req({ authorization: `Bearer ${s.g.fullKey}` }), "customers:read", { db });
    await new Promise((r) => setTimeout(r, 5));
    expect(state.lastUsedBumps).toEqual([]);
  });

  test("NOT bumped on wrong secret", async () => {
    const { authenticateApiKey } = await auth();
    const { generateKey } = await keys();
    const s = await seedValidKey();
    const forged = `${s.g.prefix}.${generateKey().fullKey.split(".")[1]}`;
    const { db, state } = makeFakeDb({ api_keys: [s.meta], api_key_credentials: [s.cred] });
    await authenticateApiKey(req({ authorization: `Bearer ${forged}` }), "customers:read", { db });
    expect(state.lastUsedBumps).toEqual([]);
  });

  test("last-used bump RPC failure does not block auth", async () => {
    const { authenticateApiKey } = await auth();
    const s = await seedValidKey("org-A", ["customers:read"]);
    const { db } = makeFakeDb({ api_keys: [s.meta], api_key_credentials: [s.cred] });
    const brokenDb = { ...db, rpc: async (fn: string, args: any) => {
      if (fn === "api_key_touch_last_used") throw new Error("db down");
      return db.rpc(fn, args);
    } };
    const r = await authenticateApiKey(req({ authorization: `Bearer ${s.g.fullKey}` }), "customers:read", { db: brokenDb });
    expect(r.ok).toBe(true);
  });
});

// ===========================================================================
// 12. AUTH FAILURE RATE LIMITER
// ===========================================================================
describe("auth failure rate limiter", () => {
  test("repeated invalid attempts trigger 429 after threshold", async () => {
    const { authenticateApiKey } = await auth();
    const s = await seedValidKey();
    const { generateKey } = await keys();
    const forged = `${s.g.prefix}.${generateKey().fullKey.split(".")[1]}`;
    const { db, state } = makeFakeDb({ api_keys: [s.meta], api_key_credentials: [s.cred] });
    let sawRateLimited = false;
    for (let i = 0; i < 40; i++) {
      const r = await authenticateApiKey(
        req({ authorization: `Bearer ${forged}`, "x-forwarded-for": "1.2.3.4" }),
        "customers:read", { db },
      );
      if (!r.ok && r.status === 429) { sawRateLimited = true; break; }
    }
    expect(sawRateLimited).toBe(true);
    // Raw IP is never stored in bucket keys.
    for (const key of state.failures.keys()) {
      expect(key).not.toContain("1.2.3.4");
      expect(key.startsWith("apik:")).toBe(true);
    }
  });

  test("successful auth does NOT bump failure counter", async () => {
    const { authenticateApiKey } = await auth();
    const s = await seedValidKey("org-A", ["customers:read"]);
    const { db, state } = makeFakeDb({ api_keys: [s.meta], api_key_credentials: [s.cred] });
    await authenticateApiKey(
      req({ authorization: `Bearer ${s.g.fullKey}`, "x-forwarded-for": "5.6.7.8" }),
      "customers:read", { db },
    );
    expect(state.failures.size).toBe(0);
  });

  test("limiter RPC failure fails-open at the counter (still returns 401, never 5xx)", async () => {
    const { authenticateApiKey } = await auth();
    const { generateKey } = await keys();
    const { db } = makeFakeDb();
    const brokenDb = { ...db, rpc: async () => { throw new Error("boom"); } };
    const r = await authenticateApiKey(
      req({ authorization: `Bearer ${generateKey().fullKey}` }),
      "customers:read", { db: brokenDb },
    );
    expect(r.ok).toBe(false);
    if (r.ok) throw new Error();
    // 401 for the caller — never grants access. Limiter degradation ≠ auth bypass.
    expect([401, 429]).toContain(r.status);
  });
});

// ===========================================================================
// 13. HEADER POLICY
// ===========================================================================
describe("header authentication policy", () => {
  test("accepts Authorization: Bearer <key>", async () => {
    const { extractKey } = await auth();
    const r = extractKey(req({ authorization: "Bearer opk_test_ABCDEFGHJKMN.ABCDEFGHJKMN01234567IL89012345AA" }));
    expect(r.key).toBe("opk_test_ABCDEFGHJKMN.ABCDEFGHJKMN01234567IL89012345AA");
    expect(r.ambiguous).toBe(false);
  });

  test("accepts X-API-Key header", async () => {
    const { extractKey } = await auth();
    const r = extractKey(req({ "x-api-key": "opk_test_ABCDEFGHJKMN.YYY" }));
    expect(r.key).toBe("opk_test_ABCDEFGHJKMN.YYY");
  });

  test("ambiguous — both headers present with different values → rejected", async () => {
    const { authenticateApiKey } = await auth();
    const { db } = makeFakeDb();
    const r = await authenticateApiKey(
      req({ authorization: "Bearer key-one", "x-api-key": "key-two" }),
      "customers:read", { db },
    );
    expect(r).toEqual({ ok: false, status: 401, code: "ambiguous_credentials" });
  });

  test("both headers with identical value is fine", async () => {
    const { authenticateApiKey } = await auth();
    const s = await seedValidKey("org-A", ["customers:read"]);
    const { db } = makeFakeDb({ api_keys: [s.meta], api_key_credentials: [s.cred] });
    const r = await authenticateApiKey(
      req({ authorization: `Bearer ${s.g.fullKey}`, "x-api-key": s.g.fullKey }),
      "customers:read", { db },
    );
    expect(r.ok).toBe(true);
  });

  test("query string and cookies are NOT accepted as credential surfaces", async () => {
    const { extractKey } = await auth();
    // The extractor reads only from `req.headers` — a URL with a key or a
    // cookie header carrying an api_key does not surface as an auth credential.
    const r = extractKey(new Request("http://localhost/x?api_key=opk_test_ABCDEFGHJKMN.YYY", {
      headers: { cookie: "api_key=opk_test_ABCDEFGHJKMN.ZZZ" },
    }));
    expect(r.key).toBeNull();
  });
});

// ===========================================================================
// 17. AUDIT SANITIZATION
// ===========================================================================
describe("audit-log metadata sanitizer", () => {
  test("strips secret / hash / pepper fields", async () => {
    const { sanitizeAuditMetadata } = await authz();
    const out = sanitizeAuditMetadata({
      name: "x",
      prefix: "opk_test_XX",
      full_key: "SHOULD_BE_STRIPPED",
      key_hash: "deadbeef",
      pepper: "SHOULD_BE_STRIPPED",
      secret: "SHOULD_BE_STRIPPED",
      API_KEY_PEPPER: "SHOULD_BE_STRIPPED",
    });
    expect(out).toEqual({ name: "x", prefix: "opk_test_XX" });
    for (const banned of ["full_key", "key_hash", "pepper", "secret", "API_KEY_PEPPER"]) {
      expect(Object.keys(out)).not.toContain(banned);
    }
  });
});

// ===========================================================================
// 15. ONE-TIME REVEAL — source-level guarantees
// ===========================================================================
describe("one-time reveal source-level guarantees", () => {
  test("api_key_credentials.key_hash is NEVER selected outside authenticate.server.ts", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const root = join(process.cwd(), "src");
    const walk = (dir: string): string[] => {
      const out: string[] = [];
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) out.push(...walk(p));
        else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
      }
      return out;
    };
    const offenders: string[] = [];
    for (const f of walk(root)) {
      if (f.endsWith("api-keys/authenticate.server.ts")) continue;
      const src = readFileSync(f, "utf-8");
      if (/api_key_credentials/.test(src) && /key_hash/.test(src)) {
        // Allow the CREATE path in api-keys.functions.ts to insert the hash
        // it just computed; disallow SELECTs.
        if (/\.select\([^)]*key_hash/.test(src)) offenders.push(f);
      }
    }
    expect(offenders).toEqual([]);
  });

  test("listApiKeys projection does not include hash/secret columns", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/lib/api-keys/api-keys.functions.ts", "utf-8");
    // The list projection lives in a `.select("id, name, key_prefix, ...")` call.
    const match = src.match(/listApiKeys[\s\S]*?\.select\(\s*"([^"]+)"/);
    expect(match).not.toBeNull();
    const cols = match![1];
    expect(cols).not.toMatch(/hash|secret|pepper/i);
  });

  test("createApiKey server-fn returns full_key only from create — not list/update/revoke", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/lib/api-keys/api-keys.functions.ts", "utf-8");
    // Only one occurrence of `full_key` — in the createApiKey return.
    const matches = src.match(/full_key/g) ?? [];
    expect(matches.length).toBe(1);
  });
});

// ===========================================================================
// 16. PEPPER FAILURE
// ===========================================================================
describe("pepper failure behavior", () => {
  test("missing pepper prevents hashing (creation impossible)", async () => {
    const { hashSecret } = await keys();
    const original = process.env.API_KEY_PEPPER;
    process.env.API_KEY_PEPPER = "";
    try {
      expect(() => hashSecret("x")).toThrow(/API_KEY_PEPPER/);
    } finally { process.env.API_KEY_PEPPER = original; }
  });

  test("short pepper rejected — no silent empty-default fallback", async () => {
    const { hashSecret } = await keys();
    const original = process.env.API_KEY_PEPPER;
    process.env.API_KEY_PEPPER = "short";
    try {
      expect(() => hashSecret("x")).toThrow(/API_KEY_PEPPER/);
    } finally { process.env.API_KEY_PEPPER = original; }
  });

  test("authenticate fails-closed if pepper is missing at auth time", async () => {
    const { authenticateApiKey } = await auth();
    const s = await seedValidKey("org-A", ["customers:read"]);
    const { db } = makeFakeDb({ api_keys: [s.meta], api_key_credentials: [s.cred] });
    const original = process.env.API_KEY_PEPPER;
    process.env.API_KEY_PEPPER = "";
    try {
      let threw = false;
      let result: any = null;
      try {
        result = await authenticateApiKey(req({ authorization: `Bearer ${s.g.fullKey}` }), "customers:read", { db });
      } catch { threw = true; }
      // Either throw or return 4xx — MUST NOT return ok:true.
      if (!threw) expect(result?.ok).toBe(false);
    } finally { process.env.API_KEY_PEPPER = original; }
  });
});

// ===========================================================================
// 19. CROSS-TENANT ISOLATION (source-level)
// ===========================================================================
describe("cross-tenant isolation invariants", () => {
  test("createApiKey and revokeApiKey scope updates by organization_id", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/lib/api-keys/api-keys.functions.ts", "utf-8");
    // Every mutation of api_keys must be pinned to organization_id.
    const updates = src.match(/\.update\([^)]*\)\s*\.eq\("id",\s*[^)]+\)\s*\.eq\("organization_id",/g) ?? [];
    expect(updates.length).toBeGreaterThanOrEqual(2); // update + revoke
  });

  test("RLS policy for api_keys selects only via has_org_role", async () => {
    const { readFileSync, readdirSync } = await import("node:fs");
    const { join } = await import("node:path");
    const migDir = join(process.cwd(), "supabase", "migrations");
    const files = readdirSync(migDir).filter((f) => f.includes("api_keys"));
    expect(files.length).toBeGreaterThan(0);
    const combined = files.map((f) => readFileSync(join(migDir, f), "utf-8")).join("\n");
    expect(combined).toMatch(/CREATE POLICY[\s\S]*api_keys[\s\S]*has_org_role/i);
  });

  test("api_key_credentials has NO grant to authenticated (server-only)", async () => {
    const { readFileSync, readdirSync } = await import("node:fs");
    const { join } = await import("node:path");
    const migDir = join(process.cwd(), "supabase", "migrations");
    const files = readdirSync(migDir).filter((f) => f.includes("api_keys"));
    const combined = files.map((f) => readFileSync(join(migDir, f), "utf-8")).join("\n");
    // Grants to authenticated on api_key_credentials would open the hash to
    // any signed-in user. Only service_role may touch it.
    expect(combined).not.toMatch(/GRANT[^;]+api_key_credentials[^;]+TO\s+authenticated/i);
    expect(combined).toMatch(/GRANT\s+ALL\s+ON\s+public\.api_key_credentials\s+TO\s+service_role/i);
  });
});
