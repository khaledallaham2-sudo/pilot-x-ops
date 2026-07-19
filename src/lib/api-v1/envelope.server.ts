// Stage D — consistent API envelope + typed error helpers.
// Every /api/v1/* route MUST return responses through these helpers so
// error shape, status codes, and headers stay stable for external callers.

export type ApiErrorCode =
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "invalid_request"
  | "unsupported_field"
  | "validation_failed"
  | "conflict"
  | "rate_limited"
  | "payload_too_large"
  | "org_mismatch"
  | "billing_limit"
  | "internal_error";

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };

export function apiOk<T>(data: T, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify({ data }), {
    ...init,
    status: init.status ?? 200,
    headers: { ...JSON_HEADERS, ...(init.headers as Record<string, string> | undefined) },
  });
}

export function apiList<T>(
  data: T[],
  pagination: { limit: number; has_more: boolean; next_cursor: string | null },
  init: ResponseInit = {},
): Response {
  return new Response(JSON.stringify({ data, pagination }), {
    ...init,
    status: init.status ?? 200,
    headers: { ...JSON_HEADERS, ...(init.headers as Record<string, string> | undefined) },
  });
}

export function apiError(
  status: number,
  code: ApiErrorCode,
  message: string,
  details?: unknown,
  extraHeaders?: Record<string, string>,
): Response {
  const body: Record<string, unknown> = { error: { code, message } };
  if (details !== undefined) body.error = { ...(body.error as any), details };
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...JSON_HEADERS, ...(extraHeaders ?? {}) },
  });
}

export const apiInvalid = (msg: string, details?: unknown) =>
  apiError(400, "invalid_request", msg, details);
export const apiValidation = (details: unknown) =>
  apiError(400, "validation_failed", "Request validation failed", details);
export const apiNotFound = () =>
  apiError(404, "not_found", "Resource not found");
export const apiConflict = (msg: string) => apiError(409, "conflict", msg);
export const apiPayloadTooLarge = (limit: number) =>
  apiError(413, "payload_too_large", `Request body exceeds ${limit} bytes`);
export const apiInternal = () =>
  apiError(500, "internal_error", "Internal server error");
export const apiRateLimited = (retryAfterSec = 60) =>
  apiError(429, "rate_limited", "Too many requests", undefined, {
    "retry-after": String(retryAfterSec),
  });

// Convert an unknown thrown value into a safe API response.
// Never leaks stack traces, provider messages, or DB internals.
export function apiFromThrown(err: unknown): Response {
  // Shape-preserving fast paths for our own tagged errors.
  const e = err as { status?: number; code?: string; message?: string } | undefined;
  if (e && typeof e.status === "number" && typeof e.code === "string") {
    return apiError((e.status ?? 500) as number, (e.code as ApiErrorCode), safeMsg(e.message));
  }
  return apiInternal();
}

function safeMsg(m?: string): string {
  if (!m) return "Request failed";
  // Strip anything that smells like a stack trace or DB error prefix.
  const first = m.split("\n")[0]!.trim();
  return first.length > 200 ? first.slice(0, 200) : first;
}
