// Server-only. Webhook crypto, signing, delivery worker helpers.
// Never import this module from client-reachable module scope.
//
// ============================================================================
// SIGNING FORMAT (for receiver documentation)
// ============================================================================
// Every delivery is signed with the endpoint's active signing secret using
// HMAC-SHA256. Signature header:
//
//   x-opspilot-signature: t=<unix_seconds>,v1=<hex_hmac_sha256>
//
// The signed string is exactly:
//
//   `${t}.${rawBody}`
//
// where rawBody is the exact bytes sent as the HTTP request body. Receivers
// MUST verify:
//   1. |now - t| < tolerance (recommended 300s) to prevent replay.
//   2. HMAC-SHA256(secret, `${t}.${rawBody}`) matches v1 using a
//      constant-time comparison.
//   3. Optionally record the x-opspilot-delivery-id header and reject
//      duplicates for stronger at-least-once → exactly-once handling.
// ============================================================================
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { validateWebhookUrl, InvalidWebhookUrlError } from "./url-guard.server";

// ---- Secret material -------------------------------------------------------

/** Mint a raw HMAC secret returned to the user ONCE at creation/rotation. */
export function mintWebhookSecret(): string {
  // 32 bytes → 43-char urlsafe base64, prefixed for identification.
  return "whsec_" + randomBytes(32).toString("base64url");
}

export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

export function last4(secret: string): string {
  return secret.slice(-4);
}

// ---- Signing ---------------------------------------------------------------

export function signPayload(secret: string, rawBody: string, timestamp: number): string {
  const signed = `${timestamp}.${rawBody}`;
  const mac = createHmac("sha256", secret).update(signed).digest("hex");
  return `t=${timestamp},v1=${mac}`;
}

export function verifySignature(
  secret: string,
  rawBody: string,
  header: string,
  toleranceSeconds = 300,
): boolean {
  const parts = Object.fromEntries(
    header.split(",").map((p) => {
      const [k, ...v] = p.split("=");
      return [k.trim(), v.join("=").trim()];
    }),
  ) as { t?: string; v1?: string };
  if (!parts.t || !parts.v1) return false;
  const ts = Number(parts.t);
  if (!Number.isFinite(ts)) return false;
  if (Math.abs(Math.floor(Date.now() / 1000) - ts) > toleranceSeconds) return false;
  const expected = createHmac("sha256", secret).update(`${ts}.${rawBody}`).digest("hex");
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(parts.v1, "hex");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

// ---- Retry / backoff -------------------------------------------------------

/**
 * HTTP status → retry classification.
 *  - 2xx: success (not called via this helper — caller decides).
 *  - 408/425/429/5xx: transient, retry.
 *  - Every other 4xx: permanent (mark dead immediately).
 *  - null (network/timeout): retry.
 */
export function isRetryableStatus(status: number | null): boolean {
  if (status == null) return true;
  if (status >= 200 && status < 300) return false;
  if (status === 408 || status === 425 || status === 429) return true;
  if (status >= 500 && status < 600) return true;
  return false; // other 4xx → permanent
}

/** Exponential backoff with jitter, capped at 6h. */
export function nextAttemptDelaySeconds(attempt: number, retryAfterSeconds?: number | null): number {
  if (retryAfterSeconds && retryAfterSeconds > 0) {
    return Math.min(retryAfterSeconds, 6 * 60 * 60);
  }
  const base = Math.min(30 * Math.pow(2, Math.max(0, attempt - 1)), 6 * 60 * 60);
  const jitter = Math.floor(Math.random() * Math.max(5, base * 0.1));
  return base + jitter;
}

function parseRetryAfter(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const n = Number(headerValue);
  if (Number.isFinite(n) && n >= 0 && n < 24 * 60 * 60) return Math.floor(n);
  const asDate = Date.parse(headerValue);
  if (Number.isFinite(asDate)) {
    const secs = Math.floor((asDate - Date.now()) / 1000);
    if (secs > 0 && secs < 24 * 60 * 60) return secs;
  }
  return null;
}

// ---- Delivery attempt ------------------------------------------------------

export interface DeliveryOutcome {
  success: boolean;
  http_status: number | null;
  duration_ms: number;
  error: string | null;
  excerpt: string | null;
  /** true → transient failure, worker should schedule another attempt. false → permanent. */
  retryable: boolean;
  /** Retry-After seconds (parsed from response), if any. */
  retry_after_seconds: number | null;
}

const MAX_EXCERPT_BYTES = 1024;
const REQUEST_TIMEOUT_MS = 10_000;

function isDev(): boolean {
  return (process.env.NODE_ENV ?? "").toLowerCase() !== "production";
}

export async function attemptDelivery(params: {
  url: string;
  secret: string;
  deliveryId: string;
  eventType: string;
  eventId: string | null;
  organizationId: string;
  attempt: number;
  payload: unknown;
  isTest: boolean;
}): Promise<DeliveryOutcome> {
  // Defence in depth: revalidate URL at delivery time (endpoint URL could
  // have been persisted before validation was tightened, or a compromised
  // manager could have written a raw row via service_role by mistake).
  try {
    validateWebhookUrl(params.url, { allowHttp: isDev() });
  } catch (e) {
    return {
      success: false,
      http_status: null,
      duration_ms: 0,
      error: e instanceof InvalidWebhookUrlError ? e.message : "url validation failed",
      excerpt: null,
      retryable: false, // permanent: rejecting bad URLs shouldn't loop
      retry_after_seconds: null,
    };
  }

  // Build rawBody ONCE. The exact bytes signed must equal the bytes sent.
  const rawBody = JSON.stringify({
    id: params.deliveryId,
    event_id: params.eventId,
    event_type: params.eventType,
    organization_id: params.organizationId,
    created_at: new Date().toISOString(),
    test: params.isTest,
    data: params.payload,
  });
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = signPayload(params.secret, rawBody, timestamp);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const start = Date.now();

  try {
    const res = await fetch(params.url, {
      method: "POST",
      signal: controller.signal,
      redirect: "manual", // never follow redirects — receiver could bounce us into private nets
      headers: {
        "content-type": "application/json",
        "user-agent": "OpsPilot-Webhooks/1.0",
        "x-opspilot-event": params.eventType,
        "x-opspilot-delivery-id": params.deliveryId,
        "x-opspilot-timestamp": String(timestamp),
        "x-opspilot-signature": signature,
        "x-opspilot-attempt": String(params.attempt),
      },
      body: rawBody,
    });

    const duration = Date.now() - start;

    // Manual redirect: any 3xx becomes a permanent failure (the receiver
    // must accept POSTs at the configured URL directly).
    if (res.status >= 300 && res.status < 400) {
      return {
        success: false,
        http_status: res.status,
        duration_ms: duration,
        error: `Redirect (${res.status}) not followed; configure the final URL directly.`,
        excerpt: null,
        retryable: false,
        retry_after_seconds: null,
      };
    }

    const excerpt = await safeExcerpt(res);
    const success = res.status >= 200 && res.status < 300;
    const retryable = !success && isRetryableStatus(res.status);
    return {
      success,
      http_status: res.status,
      duration_ms: duration,
      error: success ? null : `HTTP ${res.status}`,
      excerpt,
      retryable,
      retry_after_seconds: parseRetryAfter(res.headers.get("retry-after")),
    };
  } catch (err: unknown) {
    const duration = Date.now() - start;
    const msg = err instanceof Error ? err.message : "network error";
    return {
      success: false,
      http_status: null,
      duration_ms: duration,
      error: msg.slice(0, 500),
      excerpt: null,
      retryable: true, // network errors → retry
      retry_after_seconds: null,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function safeExcerpt(res: Response): Promise<string | null> {
  try {
    const reader = res.body?.getReader();
    if (!reader) return null;
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (total < MAX_EXCERPT_BYTES) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        total += value.length;
      }
    }
    try { await reader.cancel(); } catch { /* ignore */ }
    const merged = new Uint8Array(Math.min(total, MAX_EXCERPT_BYTES));
    let o = 0;
    for (const c of chunks) {
      const take = Math.min(c.length, merged.length - o);
      merged.set(c.subarray(0, take), o);
      o += take;
      if (o >= merged.length) break;
    }
    // Sanitize: decode as UTF-8, strip ASCII control chars (incl. terminal
    // escape sequences and NULs), truncate to byte budget. Stored value is
    // rendered as plain text in the admin UI — never as raw HTML.
    return new TextDecoder("utf-8", { fatal: false })
      .decode(merged)
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .slice(0, MAX_EXCERPT_BYTES);
  } catch {
    return null;
  }
}
