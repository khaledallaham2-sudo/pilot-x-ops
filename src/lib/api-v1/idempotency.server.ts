import { createHash } from "node:crypto";
import type { AuthenticatedKey } from "@/lib/api-keys/authenticate.server";

const MAX_KEY_LENGTH = 200;

export function fingerprintRequest(method: string, path: string, body: unknown): string {
  const canonical = JSON.stringify({ m: method.toUpperCase(), p: path, b: body ?? null });
  return createHash("sha256").update(canonical).digest("hex");
}

export interface IdempotencyHit {
  status: number;
  body: unknown;
  matched: true;
}
export interface IdempotencyMismatch {
  matched: false;
  conflict: true;
}
export interface IdempotencyMiss {
  matched: false;
  conflict: false;
}
export type IdempotencyLookup = IdempotencyHit | IdempotencyMismatch | IdempotencyMiss;

export function validIdempotencyKey(raw: string | null): string | null {
  if (!raw) return null;
  const t = raw.trim();
  if (t.length === 0 || t.length > MAX_KEY_LENGTH) return null;
  if (!/^[A-Za-z0-9._~:-]+$/.test(t)) return null;
  return t;
}

export async function lookupIdempotency(params: {
  key: string;
  endpoint: string;
  auth: AuthenticatedKey;
  fingerprint: string;
}): Promise<IdempotencyLookup> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("api_idempotency_keys")
    .select("request_fingerprint, response_status, response_body, expires_at")
    .eq("api_key_id", params.auth.keyId)
    .eq("endpoint", params.endpoint)
    .eq("idempotency_key", params.key)
    .maybeSingle();
  if (!data) return { matched: false, conflict: false };
  if (new Date((data as any).expires_at).getTime() < Date.now()) return { matched: false, conflict: false };
  if ((data as any).request_fingerprint !== params.fingerprint) return { matched: false, conflict: true };
  return {
    matched: true,
    status: (data as any).response_status,
    body: (data as any).response_body,
  };
}

export async function saveIdempotency(params: {
  key: string;
  endpoint: string;
  auth: AuthenticatedKey;
  fingerprint: string;
  status: number;
  body: unknown;
  ttlSeconds?: number;
}): Promise<void> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const expires = new Date(Date.now() + (params.ttlSeconds ?? 86400) * 1000).toISOString();
  await supabaseAdmin
    .from("api_idempotency_keys")
    .upsert({
      organization_id: params.auth.organizationId,
      api_key_id: params.auth.keyId,
      endpoint: params.endpoint,
      idempotency_key: params.key,
      request_fingerprint: params.fingerprint,
      response_status: params.status,
      response_body: params.body as any,
      expires_at: expires,
    }, { onConflict: "api_key_id,endpoint,idempotency_key" });
}
