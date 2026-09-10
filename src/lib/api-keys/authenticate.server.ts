// Server-only. Authenticates an incoming HTTP request bearing an OpsPilot
// API key. Reusable across every Stage D external API route.
//
// SECURITY INVARIANT (Stage D authorization contract)
// ----------------------------------------------------
// The authenticated organization identity returned by this function is
// IMMUTABLE for the request lifecycle. Downstream route handlers MUST
// derive `organization_id` exclusively from `AuthenticatedKey.organizationId`.
// Any `organization_id` / `org_id` / `workspace_id` field in the request
// body, query string, or URL segment MUST be ignored or rejected — never
// treated as authority. See `assertBodyOrgMatchesAuth()`.
import { createHash } from "node:crypto";
import { parseKey, hashSecret, safeEqualHex } from "./api-keys.server";
import { type ApiScope, isValidScope } from "./scopes";

export interface AuthenticatedKey {
  keyId: string;
  organizationId: string;
  scopes: ApiScope[];
  keyPrefix: string;
}

export type AuthErrorCode =
  | "missing"
  | "malformed"
  | "ambiguous_credentials"
  | "not_found"
  | "invalid"
  | "revoked"
  | "expired"
  | "insufficient_scope"
  | "rate_limited"
  | "unknown_scope";

export type AuthError =
  | { ok: false; status: 401; code: "missing" | "malformed" | "ambiguous_credentials" | "not_found" | "invalid" | "revoked" | "expired" }
  | { ok: false; status: 403; code: "insufficient_scope"; needed: ApiScope }
  | { ok: false; status: 400; code: "unknown_scope"; needed: string }
  | { ok: false; status: 429; code: "rate_limited" };

export type AuthResult = { ok: true; key: AuthenticatedKey } | AuthError;

const FAIL_WINDOW_SECONDS = 60;
const FAIL_THRESHOLD = 20; // per bucket per window; > threshold ⇒ 429

// ---------------------------------------------------------------------------
// Dependency-injectable DB surface (defaults to supabaseAdmin at call time)
// ---------------------------------------------------------------------------
export interface AuthDb {
  from(table: "api_keys" | "api_key_credentials"): {
    select(cols: string): {
      eq(col: string, val: unknown): { maybeSingle(): Promise<{ data: any; error: any }> };
    };
  };
  rpc(fn: string, args: Record<string, unknown>): Promise<{ data: unknown; error: unknown }>;
}

async function defaultDb(): Promise<AuthDb> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as AuthDb;
}

function ipBucket(ip: string, prefix: string): string {
  // SHA-256 hash of `ip|prefix` — raw client IPs are never written to
  // api_key_auth_failures.
  const h = createHash("sha256").update(`${ip}|${prefix}`).digest("hex").slice(0, 32);
  return `apik:${h}`;
}

// ---------------------------------------------------------------------------
// Credential extraction
// ---------------------------------------------------------------------------
export interface ExtractResult {
  key: string | null;
  ambiguous: boolean; // both Authorization and X-API-Key were present with different values
}

/**
 * Extract API key from `Authorization: Bearer <key>` or `X-API-Key: <key>`.
 * If both are present with DIFFERENT values, the request is ambiguous and
 * MUST be rejected (do not silently pick one). Query-string and cookie
 * credentials are never read.
 */
export function extractKey(req: Request): ExtractResult {
  const auth = req.headers.get("authorization");
  let bearer: string | null = null;
  if (auth) {
    const t = auth.trim();
    const m = /^Bearer\s+(.+)$/i.exec(t);
    bearer = (m ? m[1] : t).trim() || null;
  }
  const xHeader = req.headers.get("x-api-key");
  const x = xHeader ? xHeader.trim() || null : null;

  if (bearer && x && bearer !== x) return { key: null, ambiguous: true };
  return { key: bearer ?? x, ambiguous: false };
}

/** Best-effort client IP for rate limiting (never stored raw). */
export function clientIp(req: Request): string {
  const cf = req.headers.get("cf-connecting-ip");
  if (cf) return cf;
  const xf = req.headers.get("x-forwarded-for");
  if (xf) return xf.split(",")[0]!.trim();
  return req.headers.get("x-real-ip") ?? "0.0.0.0";
}

// ---------------------------------------------------------------------------
// Core authentication
// ---------------------------------------------------------------------------
export interface AuthenticateOptions {
  db?: AuthDb;             // for tests; production reads supabaseAdmin
  now?: () => number;      // server clock; tests may pin
}

export async function authenticateApiKey(
  req: Request,
  requiredScope: ApiScope | string,
  opts: AuthenticateOptions = {},
): Promise<AuthResult> {
  // Fail-closed on unknown scope BEFORE any DB work — prevents silent
  // acceptance of typoed scope names in Stage D route wiring.
  if (typeof requiredScope !== "string" || !isValidScope(requiredScope)) {
    return { ok: false, status: 400, code: "unknown_scope", needed: String(requiredScope) };
  }

  const db = opts.db ?? (await defaultDb());
  const now = opts.now ?? (() => Date.now());
  const ip = clientIp(req);
  const { key: raw, ambiguous } = extractKey(req);

  if (ambiguous) return { ok: false, status: 401, code: "ambiguous_credentials" };
  if (!raw) return { ok: false, status: 401, code: "missing" };

  const parsed = parseKey(raw);

  const bump = async (bucket: string) => {
    try {
      const { data } = await db.rpc("api_key_auth_failure_bump", {
        _bucket: bucket,
        _window_seconds: FAIL_WINDOW_SECONDS,
      });
      return typeof data === "number" ? data : 0;
    } catch {
      // Fail-closed for the caller (do not grant), fail-open for the limiter
      // (return 0 so we still emit the normal 401 instead of degrading to a
      // 429 storm).
      return 0;
    }
  };

  if (!parsed) {
    const n = await bump(ipBucket(ip, "malformed"));
    if (n > FAIL_THRESHOLD) return { ok: false, status: 429, code: "rate_limited" };
    return { ok: false, status: 401, code: "malformed" };
  }

  // Metadata lookup by unique prefix. Prefix alone never authenticates —
  // hash comparison below is required.
  const { data: meta } = await db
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
  if (meta.expires_at && new Date(meta.expires_at as string).getTime() < now()) {
    return { ok: false, status: 401, code: "expired" };
  }

  const { data: cred } = await db
    .from("api_key_credentials")
    .select("key_hash")
    .eq("api_key_id", meta.id)
    .maybeSingle();

  if (!cred?.key_hash) {
    // Orphaned metadata (credential deleted, e.g. by revocation race) — treat
    // exactly like a wrong secret. Never authenticate off prefix alone.
    const n = await bump(ipBucket(ip, parsed.prefix));
    if (n > FAIL_THRESHOLD) return { ok: false, status: 429, code: "rate_limited" };
    return { ok: false, status: 401, code: "invalid" };
  }

  const candidate = hashSecret(parsed.secret);
  if (!safeEqualHex(candidate, cred.key_hash as string)) {
    const n = await bump(ipBucket(ip, parsed.prefix));
    if (n > FAIL_THRESHOLD) return { ok: false, status: 429, code: "rate_limited" };
    return { ok: false, status: 401, code: "invalid" };
  }

  const scopes = (Array.isArray(meta.scopes) ? (meta.scopes as string[]) : []) as ApiScope[];
  if (!scopes.includes(requiredScope as ApiScope)) {
    // Policy: authorization failures (403) do NOT bump last_used_at. Only a
    // fully authorized call counts as "use".
    return { ok: false, status: 403, code: "insufficient_scope", needed: requiredScope as ApiScope };
  }

  // Fire-and-forget last-used bump. Failures MUST NOT block auth.
  void Promise.resolve(db.rpc("api_key_touch_last_used", { _id: meta.id })).catch(() => {});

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

// ---------------------------------------------------------------------------
// Reusable Response helpers for Stage D
// ---------------------------------------------------------------------------
export function apiUnauthorized(code: AuthErrorCode = "missing"): Response {
  return new Response(
    JSON.stringify({ error: "unauthorized", code }),
    {
      status: 401,
      headers: {
        "content-type": "application/json",
        "www-authenticate": 'Bearer realm="opspilot", error="invalid_token"',
      },
    },
  );
}

export function apiForbidden(needed?: ApiScope | string): Response {
  return new Response(
    JSON.stringify({ error: "forbidden", code: "insufficient_scope", needed }),
    { status: 403, headers: { "content-type": "application/json" } },
  );
}

export function apiRateLimited(): Response {
  return new Response(
    JSON.stringify({ error: "rate_limited" }),
    {
      status: 429,
      headers: {
        "content-type": "application/json",
        "retry-after": "60",
      },
    },
  );
}

export function apiAuthErrorResponse(err: AuthError): Response {
  if (err.status === 429) return apiRateLimited();
  if (err.status === 403) return apiForbidden(err.needed);
  if (err.status === 400) return new Response(
    JSON.stringify({ error: "bad_request", code: err.code, needed: err.needed }),
    { status: 400, headers: { "content-type": "application/json" } },
  );
  return apiUnauthorized(err.code);
}

/**
 * Convenience wrapper for Stage D route handlers. Returns either the
 * authenticated key context or a Response ready to return to the client.
 * The pattern is deliberately monomorphic — every external route uses the
 * same call site:
 *
 *     const auth = await authenticateApiRequest(request, 'customers:read')
 *     if (!auth.ok) return auth.response
 *     const { key } = auth   // key.organizationId is the ONLY org authority
 */
export async function authenticateApiRequest(
  req: Request,
  requiredScope: ApiScope | string,
  opts: AuthenticateOptions = {},
): Promise<{ ok: true; key: AuthenticatedKey } | { ok: false; response: Response }> {
  const r = await authenticateApiKey(req, requiredScope, opts);
  if (r.ok) return { ok: true, key: r.key };
  return { ok: false, response: apiAuthErrorResponse(r) };
}

/**
 * Stage D safety helper: if a request body carries an `organization_id`
 * (or common aliases) that does not match the authenticated key, reject
 * the request rather than trusting either. Callers should prefer to ignore
 * the field entirely; this helper exists for endpoints where the caller
 * expects an echoed field and we want a loud failure on mismatch.
 */
export function assertBodyOrgMatchesAuth(
  body: Record<string, unknown> | null | undefined,
  auth: AuthenticatedKey,
): void {
  if (!body || typeof body !== "object") return;
  for (const k of ["organization_id", "org_id", "workspace_id"] as const) {
    const v = (body as any)[k];
    if (typeof v === "string" && v.length > 0 && v !== auth.organizationId) {
      throw Object.assign(new Error("organization_id in body does not match authenticated key"), {
        status: 400,
        code: "org_mismatch",
      });
    }
  }
}
