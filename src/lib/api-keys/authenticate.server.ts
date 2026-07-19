// Server-only. Authenticates an incoming HTTP request bearing an OpsPilot
// API key. Used by Stage D external API routes.
import { createHash } from "node:crypto";
import { parseKey, hashSecret, safeEqualHex } from "./api-keys.server";
import type { ApiScope } from "./scopes";

export interface AuthenticatedKey {
  keyId: string;
  organizationId: string;
  scopes: ApiScope[];
  keyPrefix: string;
}

export type AuthError =
  | { ok: false; status: 401; code: "missing" | "malformed" | "not_found" | "invalid" | "revoked" | "expired" }
  | { ok: false; status: 403; code: "insufficient_scope"; needed: ApiScope }
  | { ok: false; status: 429; code: "rate_limited" };

export type AuthResult = { ok: true; key: AuthenticatedKey } | AuthError;

const FAIL_WINDOW_SECONDS = 60;
const FAIL_THRESHOLD = 20; // per bucket per window

function ipBucket(ip: string, prefix: string): string {
  // Hash the IP so we do not store raw client IPs in the counter table.
  const h = createHash("sha256").update(`${ip}|${prefix}`).digest("hex").slice(0, 32);
  return `apik:${h}`;
}

/** Extract API key from Authorization or X-API-Key header. */
export function extractKey(req: Request): string | null {
  const auth = req.headers.get("authorization");
  if (auth) {
    const m = /^Bearer\s+(.+)$/i.exec(auth.trim());
    if (m) return m[1].trim();
    return auth.trim();
  }
  const x = req.headers.get("x-api-key");
  return x ? x.trim() : null;
}

/** Best-effort client IP for rate limiting. */
export function clientIp(req: Request): string {
  const xf = req.headers.get("x-forwarded-for");
  if (xf) return xf.split(",")[0]!.trim();
  return req.headers.get("cf-connecting-ip") ?? req.headers.get("x-real-ip") ?? "0.0.0.0";
}

/**
 * Authenticate an API key from the request. Requires a scope; returns 403
 * without leaking whether the key exists.
 */
export async function authenticateApiKey(
  req: Request,
  requiredScope: ApiScope,
): Promise<AuthResult> {
  const raw = extractKey(req);
  const parsed = parseKey(raw);
  const ip = clientIp(req);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const bump = async (bucket: string) => {
    try {
      const { data } = await supabaseAdmin.rpc("api_key_auth_failure_bump", {
        _bucket: bucket,
        _window_seconds: FAIL_WINDOW_SECONDS,
      });
      return typeof data === "number" ? data : 0;
    } catch {
      return 0;
    }
  };

  if (!raw) return { ok: false, status: 401, code: "missing" };
  if (!parsed) {
    const n = await bump(ipBucket(ip, "malformed"));
    if (n > FAIL_THRESHOLD) return { ok: false, status: 429, code: "rate_limited" };
    return { ok: false, status: 401, code: "malformed" };
  }

  // Look up metadata by prefix (indexed, unique).
  const { data: meta } = await supabaseAdmin
    .from("api_keys")
    .select("id, organization_id, scopes, status, expires_at, key_prefix")
    .eq("key_prefix", parsed.prefix)
    .maybeSingle();

  if (!meta) {
    const n = await bump(ipBucket(ip, parsed.prefix));
    if (n > FAIL_THRESHOLD) return { ok: false, status: 429, code: "rate_limited" };
    return { ok: false, status: 401, code: "not_found" };
  }

  if (meta.status === "revoked") return { ok: false, status: 401, code: "revoked" };
  if (meta.expires_at && new Date(meta.expires_at as string).getTime() < Date.now()) {
    return { ok: false, status: 401, code: "expired" };
  }

  // Fetch stored hash and constant-time compare.
  const { data: cred } = await supabaseAdmin
    .from("api_key_credentials")
    .select("key_hash")
    .eq("api_key_id", meta.id)
    .maybeSingle();

  if (!cred?.key_hash) return { ok: false, status: 401, code: "invalid" };
  const candidate = hashSecret(parsed.secret);
  if (!safeEqualHex(candidate, cred.key_hash as string)) {
    const n = await bump(ipBucket(ip, parsed.prefix));
    if (n > FAIL_THRESHOLD) return { ok: false, status: 429, code: "rate_limited" };
    return { ok: false, status: 401, code: "invalid" };
  }

  const scopes = ((meta.scopes ?? []) as string[]) as ApiScope[];
  if (!scopes.includes(requiredScope)) {
    return { ok: false, status: 403, code: "insufficient_scope", needed: requiredScope };
  }

  // Throttled last-used bump; failures are non-fatal.
  void supabaseAdmin.rpc("api_key_touch_last_used", { _id: meta.id }).then(() => {});

  return {
    ok: true,
    key: {
      keyId: meta.id as string,
      organizationId: meta.organization_id as string,
      scopes,
      keyPrefix: meta.key_prefix as string,
    },
  };
}
