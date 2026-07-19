// Server-only. Webhook crypto, signing, delivery worker helpers.
// Never import this module from client-reachable module scope.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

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
// Signature format (Stripe-style, versioned): "t=<unix>,v1=<hex-hmac-sha256>"
// The signed string is `${t}.${rawBody}` — timestamp bound to payload to
// prevent replay across time.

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

/** Exponential backoff with jitter, capped at 6h. */
export function nextAttemptDelaySeconds(attempt: number): number {
  // attempt=1 → ~30s, 2→~1m, 3→~2m, 4→~5m, 5→~15m, 6→~1h, 7→~3h, 8+→6h
  const base = Math.min(30 * Math.pow(2, Math.max(0, attempt - 1)), 6 * 60 * 60);
  const jitter = Math.floor(Math.random() * Math.max(5, base * 0.1));
  return base + jitter;
}

// ---- Delivery attempt ------------------------------------------------------

export interface DeliveryOutcome {
  success: boolean;
  http_status: number | null;
  duration_ms: number;
  error: string | null;
  excerpt: string | null;
}

const MAX_EXCERPT_BYTES = 1024;
const REQUEST_TIMEOUT_MS = 10_000;

export async function attemptDelivery(params: {
  url: string;
  secret: string; // raw secret (from creation moment / cached at claim)
  deliveryId: string;
  eventType: string;
  eventId: string | null;
  organizationId: string;
  attempt: number;
  payload: unknown;
  isTest: boolean;
}): Promise<DeliveryOutcome> {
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
    const excerpt = await safeExcerpt(res);
    const duration = Date.now() - start;
    const success = res.status >= 200 && res.status < 300;
    return {
      success,
      http_status: res.status,
      duration_ms: duration,
      error: success ? null : `HTTP ${res.status}`,
      excerpt,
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
    return new TextDecoder("utf-8", { fatal: false })
      .decode(merged)
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .slice(0, MAX_EXCERPT_BYTES);
  } catch {
    return null;
  }
}
