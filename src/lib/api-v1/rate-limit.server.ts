import type { AuthenticatedKey } from "@/lib/api-keys/authenticate.server";

export type BucketKind = "read" | "write" | "ai";

// Conservative defaults per API key per 60s window.
const LIMITS: Record<BucketKind, number> = {
  read: 300,
  write: 120,
  ai: 20,
};

export function limitFor(kind: BucketKind): number { return LIMITS[kind]; }

export interface RateLimitDecision {
  allowed: boolean;
  count: number;
  limit: number;
  policy: "counted" | "fail_open" | "fail_closed";
}

/**
 * Consume one token for (apiKey, kind). Returns { allowed, count }.
 *
 * Outage policy (Stage D hardening):
 *   - read / write : fail OPEN on DB errors (`policy: "fail_open"`).
 *     Availability is preferred; abuse via read/write endpoints is bounded
 *     by request cost and higher-layer per-org quotas.
 *   - ai           : fail CLOSED on DB errors (`policy: "fail_closed"`).
 *     Each invocation makes an outbound LLM call and consumes billable
 *     credits. A limiter outage MUST NOT convert into unlimited AI usage.
 *     Callers receive a 429; recovery restores normal counting.
 */
export async function consumeRateLimit(
  auth: AuthenticatedKey,
  kind: BucketKind,
): Promise<RateLimitDecision> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.rpc("api_rate_limit_consume", {
      _org: auth.organizationId,
      _api_key: auth.keyId,
      _kind: kind,
      _window_seconds: 60,
    });
    if (error) {
      return kind === "ai"
        ? { allowed: false, count: 0, limit: LIMITS[kind], policy: "fail_closed" }
        : { allowed: true, count: 0, limit: LIMITS[kind], policy: "fail_open" };
    }
    const count = typeof data === "number" ? data : 0;
    return { allowed: count <= LIMITS[kind], count, limit: LIMITS[kind], policy: "counted" };
  } catch {
    return kind === "ai"
      ? { allowed: false, count: 0, limit: LIMITS[kind], policy: "fail_closed" }
      : { allowed: true, count: 0, limit: LIMITS[kind], policy: "fail_open" };
  }
}
