import type { AuthenticatedKey } from "@/lib/api-keys/authenticate.server";

/**
 * Write an API-originated audit row. Only sanitized metadata (no secrets,
 * no full AI prompts, no request bodies). Best-effort — never blocks the
 * response.
 */
export async function auditApi(params: {
  auth: AuthenticatedKey;
  action: string;      // e.g. "api.customer.created"
  entityType: string;  // "customer" | "ticket" | ...
  entityId: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.from("audit_logs").insert({
      organization_id: params.auth.organizationId,
      actor_user_id: null,
      action: params.action,
      entity_type: params.entityType,
      entity_id: params.entityId,
      metadata: {
        api_key_id: params.auth.keyId,
        key_prefix: params.auth.keyPrefix,
        ...sanitize(params.metadata ?? {}),
      } as any,
    });
  } catch {
    // Audit must never break API responses.
  }
}

const BANNED = new Set([
  "full_key", "key", "secret", "api_key", "authorization",
  "pepper", "api_key_pepper", "key_hash", "password", "token",
  "prompt", "system_prompt",
]);

function sanitize(o: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) {
    if (BANNED.has(k.toLowerCase())) continue;
    out[k] = v;
  }
  return out;
}
