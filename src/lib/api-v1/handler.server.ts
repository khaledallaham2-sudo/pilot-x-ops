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
  fingerprintRequest,
  lookupIdempotency,
  saveIdempotency,
  validIdempotencyKey,
} from "./idempotency.server";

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
      if (!rl.allowed) return apiRateLimited();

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

      // 4. IDEMPOTENCY (write endpoints only)
      const idemHeader = validIdempotencyKey(request.headers.get("idempotency-key"));
      if (opts.idempotent && idemHeader) {
        const fp = fingerprintRequest(opts.method, opts.endpoint, bodyRaw);
        const hit = await lookupIdempotency({
          key: idemHeader, endpoint: opts.endpoint, auth, fingerprint: fp,
        });
        if (hit.matched === false && hit.conflict) {
          return apiError(409, "conflict", "Idempotency-Key was reused with a different payload");
        }
        if (hit.matched) {
          return new Response(JSON.stringify(hit.body), {
            status: hit.status,
            headers: {
              "content-type": "application/json; charset=utf-8",
              "idempotent-replay": "true",
            },
          });
        }
      }

      // 5. HANDLE
      const url = new URL(request.url);
      const ctx: ApiContext & { body: TBody } = {
        request, auth, url, params, json: bodyRaw, body,
      };
      const res = await handler(ctx);

      // 6. IDEMPOTENCY store on success (2xx only)
      if (opts.idempotent && idemHeader && res.status >= 200 && res.status < 300) {
        // We need to buffer the response body to persist it. Response is JSON
        // by contract from these routes.
        try {
          const cloned = res.clone();
          const txt = await cloned.text();
          const parsed = txt ? JSON.parse(txt) : null;
          const fp = fingerprintRequest(opts.method, opts.endpoint, bodyRaw);
          void saveIdempotency({
            key: idemHeader, endpoint: opts.endpoint, auth, fingerprint: fp,
            status: res.status, body: parsed,
          }).catch(() => {});
        } catch {
          // do not fail the response if storage fails
        }
      }

      return res;
    } catch (err) {
      return apiFromThrown(err);
    }
  };
}
