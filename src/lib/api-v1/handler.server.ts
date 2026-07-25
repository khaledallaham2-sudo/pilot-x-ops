// Stage D — reusable request pipeline for every /api/v1/* route.
//
// Wraps every handler with:
//   1. API key authentication (Stage C helper)
//   2. Bucket-scoped rate limiting (read / write / ai)
//   3. Body size limits + JSON parse
//   4. Idempotency lookup + replay for write endpoints
//   5. Consistent error envelope
//   6. Guarantee: organizationId in AuthenticatedKey is the ONLY tenant
//      authority for downstream handlers.
import { authenticateApiRequest, type AuthenticatedKey } from "@/lib/api-keys/authenticate.server";
import type { ApiScope } from "@/lib/api-keys/scopes";
import { apiError, apiFromThrown, apiPayloadTooLarge, apiRateLimited, apiValidation } from "./envelope.server";
import { consumeRateLimit, type BucketKind } from "./rate-limit.server";
import {
  claimIdempotency,
  finalizeIdempotency,
  fingerprintRequest,
  releaseIdempotency,
  validIdempotencyKey,
} from "./idempotency.server";
import { assertUsageLimit, recordUsage } from "@/lib/billing/usage.server";
import { BillingError } from "@/lib/billing/entitlements.server";
import { BILLING_ERROR } from "@/lib/billing/features";

export interface ApiContext {
  request: Request;
  auth: AuthenticatedKey;
  url: URL;
  json: unknown; // parsed body (null for GET/DELETE)
  params: Record<string, string>;
}

export interface WithApiOptions<TBody = unknown> {
  scope: ApiScope;
  bucket: BucketKind;
  endpoint: string;                // stable identifier for audits + idempotency
  method: string;
  maxBodyBytes?: number;           // default 1 MiB
  parseBody?: boolean;             // default true for POST/PATCH/PUT/DELETE
  validate?: (body: unknown) => TBody;
  idempotent?: boolean;            // enable Idempotency-Key handling
}

const DEFAULT_MAX_BODY = 1024 * 1024;

function methodExpectsBody(m: string): boolean {
  const u = m.toUpperCase();
  return u === "POST" || u === "PATCH" || u === "PUT";
}

export function withApi<TBody = unknown>(
  opts: WithApiOptions<TBody>,
  handler: (ctx: ApiContext & { body: TBody }) => Promise<Response>,
) {
  return async ({ request, params }: { request: Request; params: Record<string, string> }): Promise<Response> => {
    try {
      // 1. AUTH
      const authResult = await authenticateApiRequest(request, opts.scope);
      if (!authResult.ok) return authResult.response;
      const { key: auth } = authResult;

      // 2. RATE LIMIT
      const rl = await consumeRateLimit(auth, opts.bucket);
      if (!rl.allowed) {
        // Surface fail-closed decisions distinctly so ops can alert on them;
        // clients still see a standard 429 shape.
        return apiRateLimited(rl.policy === "fail_closed" ? 30 : 60);
      }

      // 2b. BILLING QUOTA (Stage G). Rate limits protect infrastructure;
      // usage limits protect commercial packaging. Both must pass. AI
      // invocations are additionally checked for the `ai_interactions`
      // metric — token/cost limits are enforced inside `logInteraction`
      // once the LLM response arrives.
      try {
        await assertUsageLimit(auth.organizationId, "api_requests", 1);
        if (opts.bucket === "ai") {
          await assertUsageLimit(auth.organizationId, "ai_interactions", 1);
        }
      } catch (err) {
        if (err instanceof BillingError) {
          const status = err.code === BILLING_ERROR.subscription_required ? 402 : 402;
          return apiError(status, "billing_limit", err.message, undefined, {
            "x-billing-error": err.code,
            ...(err.metric ? { "x-billing-metric": err.metric } : {}),
          });
        }
        // Billing-infra failures (RPC errors, connection issues, etc.) should
        // not hard-block API requests. Log and continue instead of returning 500.
        console.error("[billing] assertUsageLimit threw non-BillingError:", (err as Error)?.message ?? err);
      }

      // 3. BODY
      let bodyRaw: unknown = null;
      let bodyText = "";
      const shouldParse = opts.parseBody ?? methodExpectsBody(opts.method);
      if (shouldParse) {
        const max = opts.maxBodyBytes ?? DEFAULT_MAX_BODY;
        // Fast reject via Content-Length when caller is honest.
        const cl = Number(request.headers.get("content-length") ?? "0");
        if (cl > max) return apiPayloadTooLarge(max);
        bodyText = await request.text();
        if (bodyText.length > max) return apiPayloadTooLarge(max);
        if (bodyText.length > 0) {
          try {
            bodyRaw = JSON.parse(bodyText);
          } catch {
            return apiError(400, "invalid_request", "Body is not valid JSON");
          }
          if (typeof bodyRaw !== "object" || bodyRaw === null || Array.isArray(bodyRaw)) {
            return apiError(400, "invalid_request", "Body must be a JSON object");
          }
        }
      }

      // 3b. VALIDATION
      let body: TBody;
      try {
        body = opts.validate ? opts.validate(bodyRaw ?? {}) : (bodyRaw as TBody);
      } catch (e: any) {
        return apiValidation(e?.message ?? "validation error");
      }

      // 4. IDEMPOTENCY (write endpoints only). Atomic claim/finalize.
      const idemHeader = validIdempotencyKey(request.headers.get("idempotency-key"));
      // Scope the claim to the concrete resource, not just the route
      // template: the same key+body sent to /conversations/A and
      // /conversations/B must claim independently — never replay A's cached
      // response for B. Params are stable-serialized (sorted keys).
      const sortedParams = Object.fromEntries(Object.entries(params ?? {}).sort(([a], [b]) => a.localeCompare(b)));
      const idemEndpoint = `${opts.endpoint} ${JSON.stringify(sortedParams)}`;
      let claimed = false;
      let fingerprint = "";
      if (opts.idempotent && idemHeader) {
        fingerprint = fingerprintRequest(opts.method, idemEndpoint, bodyRaw);
        const claim = await claimIdempotency({
          key: idemHeader, endpoint: idemEndpoint, auth, fingerprint,
        });
        if (claim.state === "fingerprint_mismatch") {
          return apiError(409, "conflict", "Idempotency-Key was reused with a different payload");
        }
        if (claim.state === "in_flight") {
          return apiError(409, "conflict", "A request with this Idempotency-Key is still being processed", undefined, { "retry-after": "1" });
        }
        if (claim.state === "replay") {
          return new Response(JSON.stringify(claim.body), {
            status: claim.status,
            headers: {
              "content-type": "application/json; charset=utf-8",
              "idempotent-replay": "true",
            },
          });
        }
        claimed = true;
      }

      // 5. HANDLE
      const url = new URL(request.url);
      const ctx: ApiContext & { body: TBody } = {
        request, auth, url, params, json: bodyRaw, body,
      };
      let res: Response;
      try {
        res = await handler(ctx);
      } catch (err) {
        if (claimed) {
          void releaseIdempotency({ key: idemHeader!, endpoint: idemEndpoint, auth }).catch(() => {});
        }
        return apiFromThrown(err);
      }

      // 6. IDEMPOTENCY finalize on 2xx; release on non-2xx so retries succeed.
      if (claimed) {
        if (res.status >= 200 && res.status < 300) {
          try {
            const cloned = res.clone();
            const txt = await cloned.text();
            const parsed = txt ? JSON.parse(txt) : null;
            void finalizeIdempotency({
              key: idemHeader!, endpoint: idemEndpoint, auth,
              status: res.status, body: parsed,
            }).catch(() => {});
          } catch {
            // If we can't buffer the body, drop the claim so retries work.
            void releaseIdempotency({ key: idemHeader!, endpoint: idemEndpoint, auth }).catch(() => {});
          }
        } else {
          void releaseIdempotency({ key: idemHeader!, endpoint: idemEndpoint, auth }).catch(() => {});
        }
      }

      // 7. USAGE METERING (Stage F). Counted per FRESH handler execution —
      // idempotent replays never reach this line because they returned above
      // at claim.state === "replay". Deterministic key: idem-header when
      // present so a retry inside the same idem window is a no-op; otherwise
      // a random suffix so we count each fresh call exactly once.
      const usageKey = idemHeader
        ? `api:${idemHeader}`
        : `api:${crypto.randomUUID()}`;
      // The billing ledger dedupes forever on (org, metric, key), while API
      // idempotency keys expire after 24h and are scoped per-endpoint — so
      // namespace the metering key by endpoint + UTC day, otherwise legit
      // fresh calls (key reused on another endpoint, or after expiry) would
      // be silently un-metered.
      const meteredKey = `${usageKey}:${opts.endpoint}:${new Date().toISOString().slice(0, 10)}`;
      if (res.status >= 200 && res.status < 300) {
        void recordUsage({
          orgId: auth.organizationId, metric: "api_requests", quantity: 1,
          sourceType: "api_request", sourceId: null,
          idempotencyKey: meteredKey,
          metadata: { endpoint: opts.endpoint, method: opts.method },
        }).catch((e) => console.error("[billing.usage] api_requests metering failed", (e as Error).message));
      }

      return res;
    } catch (err) {
      return apiFromThrown(err);
    }
  };
}
