// Phase 6 · Paddle Stage 1-4 skeleton — provider adapter for current
// Paddle Billing (NOT Paddle Classic).
//
// This file owns EVERY direct reference to the Paddle API surface. Product
// code interacts through the BillingProvider interface only.
//
// Implemented in this stage:
//   - Config resolution (env-scoped API base + secrets)
//   - Webhook signature verification (Paddle Notifications HMAC scheme)
//   - Subscription normalization (Paddle status → internal SubscriptionStatus)
//   - Low-level API helpers (getSubscription)
//
// Deferred to Stage 5-6 (checkout / portal flows), Stage 8 (event handlers),
// Stage 13 (updateSubscription), Stage 14 (cancelSubscription).

import { timingSafeEqual, createHmac } from "node:crypto";
import {
  BillingProviderError,
  type BillingEnvironment,
  type BillingProvider,
  type CheckoutParams,
  type CheckoutResult,
  type NormalizedSubscription,
  type PortalParams,
  type PortalResult,
  type VerifiedWebhook,
} from "./types";
import type { SubscriptionStatus } from "@/lib/billing/subscription-policy";

// ---------------------------------------------------------------------------
// Config

interface PaddleConfig {
  apiKey: string;
  webhookSecret: string;
  environment: BillingEnvironment;
  apiBase: string;
}

function resolveConfig(): PaddleConfig {
  const apiKey = process.env.PADDLE_API_KEY ?? "";
  const webhookSecret = process.env.PADDLE_WEBHOOK_SECRET ?? "";
  const envRaw = (process.env.PADDLE_ENVIRONMENT ?? "sandbox").toLowerCase();
  if (envRaw !== "sandbox" && envRaw !== "production") {
    throw new BillingProviderError("not_configured", `PADDLE_ENVIRONMENT must be "sandbox" or "production" (got "${envRaw}")`);
  }
  if (!apiKey) throw new BillingProviderError("not_configured", "PADDLE_API_KEY is not configured");
  if (!webhookSecret) throw new BillingProviderError("not_configured", "PADDLE_WEBHOOK_SECRET is not configured");
  return {
    apiKey,
    webhookSecret,
    environment: envRaw as BillingEnvironment,
    apiBase: envRaw === "production" ? "https://api.paddle.com" : "https://sandbox-api.paddle.com",
  };
}

// ---------------------------------------------------------------------------
// Status mapping — Paddle Billing subscription statuses (2024+):
//   active, canceled, past_due, paused, trialing
// (Paddle Classic used different codes; we deliberately don't accept them.)
//
// Mapping documented for the Paddle Stage 11 report:
//   paddle "active"     → "active"
//   paddle "trialing"   → "trialing"
//   paddle "past_due"   → "past_due"
//   paddle "paused"     → "paused"
//   paddle "canceled"   → "canceled"
//
// Paddle does not model "unpaid" / "incomplete" separately — they surface as
// past_due or transaction-level failures. Those transitions are handled at
// the event layer (Stage 8) not at status normalization.
const STATUS_MAP: Record<string, SubscriptionStatus> = {
  active: "active",
  trialing: "trialing",
  past_due: "past_due",
  paused: "paused",
  canceled: "canceled",
};

function mapStatus(raw: string): SubscriptionStatus {
  return STATUS_MAP[raw] ?? "incomplete";
}

// ---------------------------------------------------------------------------
// Webhook signature — Paddle Notifications v1.
// Header: `Paddle-Signature: ts=<unix>;h1=<hexHmac>`
// Signature body: `${ts}:${rawBody}` HMAC-SHA256 with the notification
// destination secret key. Reference:
// https://developer.paddle.com/webhooks/signature-verification
async function verifyPaddleSignature(rawBody: string, headers: Headers, secret: string): Promise<void> {
  const header = headers.get("paddle-signature") ?? "";
  if (!header) throw new BillingProviderError("invalid_signature", "missing Paddle-Signature header");

  const parts = new Map<string, string>();
  for (const seg of header.split(";")) {
    const [k, v] = seg.split("=");
    if (k && v) parts.set(k.trim(), v.trim());
  }
  const ts = parts.get("ts");
  const h1 = parts.get("h1");
  if (!ts || !h1) throw new BillingProviderError("invalid_signature", "malformed Paddle-Signature header");

  // Reject signatures older than 5 minutes — replay defense.
  const tsNum = Number(ts);
  if (!Number.isFinite(tsNum) || Math.abs(Date.now() / 1000 - tsNum) > 300) {
    throw new BillingProviderError("invalid_signature", "signature timestamp outside allowed window");
  }

  const computed = createHmac("sha256", secret).update(`${ts}:${rawBody}`).digest("hex");
  const a = Buffer.from(computed, "utf8");
  const b = Buffer.from(h1, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new BillingProviderError("invalid_signature", "signature mismatch");
  }
}

// ---------------------------------------------------------------------------
// HTTP helper

async function paddleFetch<T = unknown>(cfg: PaddleConfig, path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${cfg.apiBase}${path}`, {
    ...init,
    headers: {
      "authorization": `Bearer ${cfg.apiKey}`,
      "content-type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new BillingProviderError(
      res.status === 404 ? "not_found" : "provider_error",
      `Paddle ${init?.method ?? "GET"} ${path} → ${res.status}: ${body.slice(0, 300)}`,
    );
  }
  return (await res.json()) as T;
}

// ---------------------------------------------------------------------------
// Normalization

interface PaddleSubscriptionShape {
  id: string;
  status: string;
  customer_id: string;
  current_billing_period?: { starts_at?: string | null; ends_at?: string | null } | null;
  started_at?: string | null;
  first_billed_at?: string | null;
  next_billed_at?: string | null;
  canceled_at?: string | null;
  scheduled_change?: { action?: string; effective_at?: string | null } | null;
  items?: Array<{ price?: { id?: string } | null }>;
  // trialing metadata
  trial_dates?: { starts_at?: string | null; ends_at?: string | null } | null;
}

function normalizePaddleSubscription(raw: unknown, env: BillingEnvironment): NormalizedSubscription {
  const s = raw as PaddleSubscriptionShape;
  if (!s || typeof s !== "object" || !s.id || !s.status) {
    throw new BillingProviderError("provider_error", "invalid Paddle subscription payload");
  }
  const priceId = s.items?.[0]?.price?.id ?? null;
  const scheduledCancel =
    s.scheduled_change?.action === "cancel" ? s.scheduled_change?.effective_at ?? null : null;

  return {
    providerSubscriptionId: s.id,
    providerCustomerId: s.customer_id,
    providerPriceId: priceId,
    status: mapStatus(s.status),
    currentPeriodStart: s.current_billing_period?.starts_at ?? null,
    currentPeriodEnd: s.current_billing_period?.ends_at ?? null,
    trialStart: s.trial_dates?.starts_at ?? null,
    trialEnd: s.trial_dates?.ends_at ?? null,
    cancelAtPeriodEnd: Boolean(scheduledCancel),
    canceledAt: s.canceled_at ?? null,
    environment: env,
    rawStatus: s.status,
  };
}

// ---------------------------------------------------------------------------
// Provider implementation

export function createPaddleProvider(): BillingProvider {
  const cfg = resolveConfig();

  return {
    code: "paddle",
    environment: cfg.environment,

    async verifyWebhook(rawBody, headers): Promise<VerifiedWebhook> {
      await verifyPaddleSignature(rawBody, headers, cfg.webhookSecret);
      let parsed: any;
      try {
        parsed = JSON.parse(rawBody);
      } catch {
        throw new BillingProviderError("provider_error", "webhook body is not valid JSON");
      }
      const id = parsed?.event_id ?? parsed?.notification_id;
      const type = parsed?.event_type;
      const occurred = parsed?.occurred_at ?? new Date().toISOString();
      if (!id || !type) throw new BillingProviderError("provider_error", "webhook missing event_id or event_type");
      return { providerEventId: String(id), eventType: String(type), occurredAt: String(occurred), payload: parsed };
    },

    normalizeSubscription(raw): NormalizedSubscription {
      return normalizePaddleSubscription(raw, cfg.environment);
    },

    async getSubscription(id): Promise<NormalizedSubscription | null> {
      try {
        const res = await paddleFetch<{ data: unknown }>(cfg, `/subscriptions/${encodeURIComponent(id)}`);
        return normalizePaddleSubscription(res.data, cfg.environment);
      } catch (err) {
        if (err instanceof BillingProviderError && err.code === "not_found") return null;
        throw err;
      }
    },

    // Stages 5, 6, 13, 14 — implemented in the follow-up turn once the
    // checkout / portal / event-handler surface lands. Kept as clearly
    // labelled stubs so callers get an explicit error instead of silent
    // undefined behavior.
    async createCheckout(_params: CheckoutParams): Promise<CheckoutResult> {
      throw new BillingProviderError("not_supported", "Paddle checkout is not enabled yet — pending Stage 5");
    },
    async createCustomerPortalSession(_params: PortalParams): Promise<PortalResult> {
      throw new BillingProviderError("not_supported", "Paddle customer portal is not enabled yet — pending Stage 6");
    },
    async cancelSubscription(_id, _opts): Promise<void> {
      throw new BillingProviderError("not_supported", "cancel via Paddle Customer Portal — direct API cancel pending Stage 14");
    },
  };
}

// ---------------------------------------------------------------------------
// Test-only exports

export const __testing = {
  mapStatus,
  normalizePaddleSubscription,
  verifyPaddleSignature,
};
