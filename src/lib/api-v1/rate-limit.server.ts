import type { AuthenticatedKey } from "@/lib/api-keys/authenticate.server";

export type BucketKind = "read" | "write" | "ai";

// Conservative defaults per API key per 60s window.
const LIMITS: Record<BucketKind, number> = {
  read: 300,
  write: 120,
  ai: 20,
};

export function limitFor(kind: BucketKind): number { return LIMITS[kind]; }

/**
 * Consume one token for (apiKey, kind). Returns { allowed, count }.
 * Fails OPEN on DB errors (allowed=true) to avoid making a limiter outage
 * take down the API. Counter integrity is best-effort.
 */
export async function consumeRateLimit(
  auth: AuthenticatedKey,
  kind: BucketKind,
): Promise<{ allowed: boolean; count: number; limit: number }> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.rpc("api_rate_limit_consume", {
      _org: auth.organizationId,
      _api_key: auth.keyId,
      _kind: kind,
      _window_seconds: 60,
    });
    if (error) return { allowed: true, count: 0, limit: LIMITS[kind] };
    const count = typeof data === "number" ? data : 0;
    return { allowed: count <= LIMITS[kind], count, limit: LIMITS[kind] };
  } catch {
    return { allowed: true, count: 0, limit: LIMITS[kind] };
  }
}
