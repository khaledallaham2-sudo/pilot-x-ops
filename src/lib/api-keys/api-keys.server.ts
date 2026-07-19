// Server-only. Key issuance, hashing, parsing, verification.
// Blocked from client bundles by the *.server.ts naming.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// ---------------------------------------------------------------------------
// Key format
// ---------------------------------------------------------------------------
// Full key:   opk_<env>_<prefix12>.<secret32>
//   - env: "live" | "test"
//   - prefix12: 12-char base32 crockford (public, indexed lookup key)
//   - secret32: 32-char base32 crockford (~160 bits of entropy)
// Only the SHA-256 HMAC of secret32 (with server pepper) is stored.
// Prefix is stored in `api_keys.key_prefix` for O(1) lookup.

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const PREFIX_LEN = 12;
const SECRET_LEN = 32;
const KEY_ENV = (process.env.NODE_ENV ?? "").toLowerCase() === "production" ? "live" : "test";

function randomCrockford(n: number): string {
  const bytes = randomBytes(n);
  let out = "";
  for (let i = 0; i < n; i++) out += CROCKFORD[bytes[i] % 32];
  return out;
}

function pepper(): Buffer {
  const p = process.env.API_KEY_PEPPER;
  if (!p || p.length < 16) {
    throw new Error("API_KEY_PEPPER is not configured");
  }
  return Buffer.from(p, "utf8");
}

export function hashSecret(secret: string): string {
  return createHmac("sha256", pepper()).update(secret, "utf8").digest("hex");
}

export interface GeneratedKey {
  fullKey: string;     // shown once to the user
  prefix: string;      // opk_<env>_<prefix12>
  keyHint: string;     // last 4 chars of secret
  keyHash: string;     // hex of HMAC-SHA256(secret, pepper)
}

export function generateKey(): GeneratedKey {
  const prefixCore = randomCrockford(PREFIX_LEN);
  const secret = randomCrockford(SECRET_LEN);
  const prefix = `opk_${KEY_ENV}_${prefixCore}`;
  const fullKey = `${prefix}.${secret}`;
  return {
    fullKey,
    prefix,
    keyHint: secret.slice(-4),
    keyHash: hashSecret(secret),
  };
}

export interface ParsedKey {
  prefix: string;
  secret: string;
}

/** Parse an incoming API key. Returns null on any shape mismatch. */
export function parseKey(raw: string | null | undefined): ParsedKey | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  // Accept both "opk_live_XXX.YYY" and "Bearer opk_..." shapes are handled by caller.
  if (trimmed.length < 20 || trimmed.length > 200) return null;
  const m = /^(opk_(?:live|test)_[0-9A-HJKMNP-TV-Z]{12})\.([0-9A-HJKMNP-TV-Z]{32})$/.exec(trimmed);
  if (!m) return null;
  return { prefix: m[1], secret: m[2] };
}

/** Constant-time equality on hex strings of the same length. */
export function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  const ab = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  if (ab.length !== bb.length || ab.length === 0) return false;
  return timingSafeEqual(ab, bb);
}
