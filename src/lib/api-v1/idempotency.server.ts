// Stage D idempotency layer.
//
// Concurrency guarantees (hardening pass):
//   - `claimIdempotency` atomically INSERTs a row with response_status = 0
//     (in-flight marker) protected by the unique index
//     (api_key_id, endpoint, idempotency_key).
//   - Concurrent duplicate requests race on the same INSERT; the loser
//     receives an `in_flight` reply and MUST NOT run the handler again.
//   - `finalizeIdempotency` UPDATEs the row with the real status/body.
//     If the caller never finalizes (crash), the placeholder eventually
//     expires and future requests may retry.
//   - Same key + different payload ⇒ `fingerprint_mismatch` (409).
//   - Idempotency is always scoped by (api_key_id, endpoint, key). Two
//     different keys — same or different org — never collide.
import { createHash } from "node:crypto";
import type { AuthenticatedKey } from "@/lib/api-keys/authenticate.server";

const MAX_KEY_LENGTH = 200;
const IN_FLIGHT_STATUS = 0;

export function fingerprintRequest(method: string, path: string, body: unknown): string {
  const canonical = JSON.stringify({ m: method.toUpperCase(), p: path, b: body ?? null });
  return createHash("sha256").update(canonical).digest("hex");
}

export type ClaimResult =
  | { state: "fresh" }                                  // caller runs the handler
  | { state: "replay"; status: number; body: unknown }  // completed earlier → return cached
  | { state: "in_flight" }                              // concurrent duplicate in progress
  | { state: "fingerprint_mismatch" };                  // same key, different payload

export interface IdempotencyDeps {
  db?: any;
  now?: () => number;
}

async function defaultDb() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

export function validIdempotencyKey(raw: string | null): string | null {
  if (!raw) return null;
  const t = raw.trim();
  if (t.length === 0 || t.length > MAX_KEY_LENGTH) return null;
  if (!/^[A-Za-z0-9._~:-]+$/.test(t)) return null;
  return t;
}

/**
 * Atomically claim an idempotency key. First writer wins the race and
 * receives `fresh`; concurrent writers receive `in_flight`.
 */
export async function claimIdempotency(params: {
  key: string;
  endpoint: string;
  auth: AuthenticatedKey;
  fingerprint: string;
  ttlSeconds?: number;
  deps?: IdempotencyDeps;
}): Promise<ClaimResult> {
  const db = params.deps?.db ?? (await defaultDb());
  const now = params.deps?.now ?? Date.now;
  const expires = new Date(now() + (params.ttlSeconds ?? 86400) * 1000).toISOString();

  // Expired records must be removed before competing for a new unique claim.
  const { error: pruneError } = await db.from("api_idempotency_keys").delete()
    .eq("api_key_id", params.auth.keyId)
    .eq("endpoint", params.endpoint)
    .eq("idempotency_key", params.key)
    .lt("expires_at", new Date(now()).toISOString());
  if (pruneError) throw new Error("Idempotency store unavailable");

  // Attempt to INSERT the in-flight placeholder. If it succeeds we own the
  // slot. If it conflicts we read the existing row.
  const { error: insErr } = await db.from("api_idempotency_keys").insert({
    organization_id: params.auth.organizationId,
    api_key_id: params.auth.keyId,
    endpoint: params.endpoint,
    idempotency_key: params.key,
    request_fingerprint: params.fingerprint,
    response_status: IN_FLIGHT_STATUS,
    response_body: { in_flight: true },
    expires_at: expires,
  });

  if (!insErr) return { state: "fresh" };
  if (insErr.code !== "23505") throw new Error("Idempotency store unavailable");

  // Uniqueness violation ⇒ some row exists. Load it and dispatch.
  const { data } = await db
    .from("api_idempotency_keys")
    .select("request_fingerprint, response_status, response_body, expires_at")
    .eq("api_key_id", params.auth.keyId)
    .eq("endpoint", params.endpoint)
    .eq("idempotency_key", params.key)
    .maybeSingle();

  if (!data) throw new Error("Idempotency claim changed; retry the request");
  if (new Date((data as any).expires_at).getTime() < now()) return { state: "in_flight" };
  if ((data as any).request_fingerprint !== params.fingerprint) return { state: "fingerprint_mismatch" };
  if ((data as any).response_status === IN_FLIGHT_STATUS) return { state: "in_flight" };
  return {
    state: "replay",
    status: (data as any).response_status,
    body: (data as any).response_body,
  };
}

/** Persist the final response body/status for a claimed idempotency key. */
export async function finalizeIdempotency(params: {
  key: string;
  endpoint: string;
  auth: AuthenticatedKey;
  status: number;
  body: unknown;
  deps?: IdempotencyDeps;
}): Promise<void> {
  // NOTE: The stored body is exactly the JSON API response envelope. It
  // MUST NOT contain secrets, key hashes, auth context, or provider raw
  // credentials — call sites already redact these before responding.
  const db = params.deps?.db ?? (await defaultDb());
  const { error } = await db.from("api_idempotency_keys")
    .update({ response_status: params.status, response_body: params.body as any })
    .eq("api_key_id", params.auth.keyId)
    .eq("endpoint", params.endpoint)
    .eq("idempotency_key", params.key);
  if (error) throw new Error("Idempotency finalization failed");
}

/** Release a claimed slot on non-2xx / handler error so retries can succeed. */
export async function releaseIdempotency(params: {
  key: string;
  endpoint: string;
  auth: AuthenticatedKey;
  deps?: IdempotencyDeps;
}): Promise<void> {
  const db = params.deps?.db ?? (await defaultDb());
  await db.from("api_idempotency_keys")
    .delete()
    .eq("api_key_id", params.auth.keyId)
    .eq("endpoint", params.endpoint)
    .eq("idempotency_key", params.key)
    .eq("response_status", IN_FLIGHT_STATUS);
}
