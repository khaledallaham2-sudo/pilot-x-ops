// Phase 6 · Stripe adapter — implements the provider-agnostic BillingProvider
// interface against the Stripe REST API (bring-your-own-key mode).
//
// This file owns EVERY direct reference to the Stripe API surface. Product
// code interacts through the BillingProvider interface only.
//
// Security invariants:
//   - verifyWebhook uses the RAW request body BEFORE parsing.
//   - Stripe signatures follow the `t=<unix>,v1=<hex>` scheme with a
//     tolerance window (default 300s) — we enforce that timing-safely.
//   - Checkout / Portal resolve plan → Stripe price via the DB catalog
//     (billing_plan_prices where provider='stripe'); we never trust a
//     provider_price_id from the client.
//   - Environment is inferred from the secret key prefix (`sk_test_` →
//     sandbox, `sk_live_` → production).

import { createHmac, timingSafeEqual } from "node:crypto";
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

interface StripeConfig {
  apiKey: string;
  webhookSecret: string;
  environment: BillingEnvironment;
  apiBase: string;
  apiVersion: string;
}

function resolveConfig(): StripeConfig {
  const apiKey = process.env.STRIPE_SECRET_KEY ?? "";
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET ?? "";
  if (!apiKey) throw new BillingProviderError("not_configured", "STRIPE_SECRET_KEY is not configured");
  if (!webhookSecret) throw new BillingProviderError("not_configured", "STRIPE_WEBHOOK_SECRET is not configured");

  // Environment inferred from key prefix — a live key MUST NOT be used in
  // sandbox flows, and a test key MUST NOT be used in production.
  let environment: BillingEnvironment;
  if (apiKey.startsWith("sk_live_") || apiKey.startsWith("rk_live_")) environment = "production";
  else if (apiKey.startsWith("sk_test_") || apiKey.startsWith("rk_test_")) environment = "sandbox";
  else throw new BillingProviderError("not_configured", "STRIPE_SECRET_KEY must start with sk_test_ or sk_live_");

  return {
    apiKey,
    webhookSecret,
    environment,
    apiBase: "https://api.stripe.com",
    apiVersion: process.env.STRIPE_API_VERSION ?? "2024-06-20",
  };
}

// ---------------------------------------------------------------------------
// Status mapping — Stripe subscription statuses:
//   trialing, active, past_due, canceled, unpaid, incomplete,
//   incomplete_expired, paused
// (`paused` is used by the Stripe billing engine when payment collection
// is paused.) All map 1:1 to the internal vocabulary defined in
// subscription-policy.ts.
const STATUS_MAP: Record<string, SubscriptionStatus> = {
  trialing: "trialing",
  active: "active",
  past_due: "past_due",
  canceled: "canceled",
  unpaid: "unpaid",
  incomplete: "incomplete",
  incomplete_expired: "incomplete_expired",
  paused: "paused",
};

function mapStatus(raw: string): SubscriptionStatus {
  return STATUS_MAP[raw] ?? "incomplete";
}

// ---------------------------------------------------------------------------
// Webhook signature — Stripe uses:
//   Stripe-Signature: t=<unix>,v1=<hexHmac>[,v0=<legacy>]
// Signed payload: `${t}.${rawBody}` HMAC-SHA256 with the endpoint secret
// (whsec_...). Tolerance window rejects replays. Multiple v1 entries can
// appear during secret rotation — we accept the payload if ANY matches.
// Reference: https://stripe.com/docs/webhooks/signatures
const DEFAULT_TOLERANCE_SEC = 300;

async function verifyStripeSignature(
  rawBody: string,
  headers: Headers,
  secret: string,
  now: number = Math.floor(Date.now() / 1000),
  toleranceSec: number = DEFAULT_TOLERANCE_SEC,
): Promise<void> {
  const header = headers.get("stripe-signature") ?? "";
  if (!header) throw new BillingProviderError("invalid_signature", "missing Stripe-Signature header");

  let ts: string | null = null;
  const v1s: string[] = [];
  for (const seg of header.split(",")) {
    const eq = seg.indexOf("=");
    if (eq === -1) continue;
    const k = seg.slice(0, eq).trim();
    const v = seg.slice(eq + 1).trim();
    if (k === "t") ts = v;
    else if (k === "v1") v1s.push(v);
  }
  if (!ts || v1s.length === 0) {
    throw new BillingProviderError("invalid_signature", "malformed Stripe-Signature header");
  }

  const tsNum = Number(ts);
  if (!Number.isFinite(tsNum) || Math.abs(now - tsNum) > toleranceSec) {
    throw new BillingProviderError("invalid_signature", "signature timestamp outside allowed window");
  }

  const computed = createHmac("sha256", secret).update(`${ts}.${rawBody}`).digest("hex");
  const a = Buffer.from(computed, "utf8");
  let matched = false;
  for (const sig of v1s) {
    const b = Buffer.from(sig, "utf8");
    if (a.length === b.length && timingSafeEqual(a, b)) {
      matched = true;
      break;
    }
  }
  if (!matched) throw new BillingProviderError("invalid_signature", "signature mismatch");
}

// ---------------------------------------------------------------------------
// HTTP helper — Stripe requires application/x-www-form-urlencoded for POSTs.

function toFormBody(params: Record<string, string | number | undefined | null>): string {
  const parts: string[] = [];
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  }
  return parts.join("&");
}

async function stripeFetch<T = unknown>(
  cfg: StripeConfig,
  path: string,
  init?: { method?: "GET" | "POST" | "DELETE"; body?: Record<string, string | number | undefined | null>; idempotencyKey?: string },
): Promise<T> {
  const method = init?.method ?? "GET";
  const headers: Record<string, string> = {
    "authorization": `Bearer ${cfg.apiKey}`,
    "stripe-version": cfg.apiVersion,
  };
  let body: string | undefined;
  if (init?.body && method !== "GET") {
    body = toFormBody(init.body);
    headers["content-type"] = "application/x-www-form-urlencoded";
  }
  if (init?.idempotencyKey) headers["idempotency-key"] = init.idempotencyKey;

  const res = await fetch(`${cfg.apiBase}${path}`, { method, headers, body });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new BillingProviderError(
      res.status === 404 ? "not_found" : "provider_error",
      `Stripe ${method} ${path} → ${res.status}: ${text.slice(0, 300)}`,
    );
  }
  return (await res.json()) as T;
}

// ---------------------------------------------------------------------------
// Normalization

interface StripeSubscriptionShape {
  id: string;
  status: string;
  customer: string;
  current_period_start?: number | null;
  current_period_end?: number | null;
  trial_start?: number | null;
  trial_end?: number | null;
  cancel_at_period_end?: boolean | null;
  canceled_at?: number | null;
  items?: { data?: Array<{ price?: { id?: string } | null }> } | null;
}

function unixToIso(n: number | null | undefined): string | null {
  if (!n || !Number.isFinite(n)) return null;
  return new Date(n * 1000).toISOString();
}

function normalizeStripeSubscription(raw: unknown, env: BillingEnvironment): NormalizedSubscription {
  const s = raw as StripeSubscriptionShape;
  if (!s || typeof s !== "object" || !s.id || !s.status || !s.customer) {
    throw new BillingProviderError("provider_error", "invalid Stripe subscription payload");
  }
  const priceId = s.items?.data?.[0]?.price?.id ?? null;
  return {
    providerSubscriptionId: s.id,
    providerCustomerId: s.customer,
    providerPriceId: priceId,
    status: mapStatus(s.status),
    currentPeriodStart: unixToIso(s.current_period_start),
    currentPeriodEnd: unixToIso(s.current_period_end),
    trialStart: unixToIso(s.trial_start),
    trialEnd: unixToIso(s.trial_end),
    cancelAtPeriodEnd: Boolean(s.cancel_at_period_end),
    canceledAt: unixToIso(s.canceled_at),
    environment: env,
    rawStatus: s.status,
  };
}

// ---------------------------------------------------------------------------
// Plan → Stripe price resolution (server-authoritative)

export async function resolvePriceId(planCode: string, interval: "month" | "year"): Promise<string> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: plan, error: planErr } = await supabaseAdmin
    .from("billing_plans")
    .select("id")
    .eq("code", planCode)
    .eq("status", "active")
    .eq("is_internal", false)
    .maybeSingle();
  if (planErr) throw new BillingProviderError("provider_error", `plan lookup failed: ${planErr.message}`);
  if (!plan) throw new BillingProviderError("not_found", `plan "${planCode}" not found`);

  const { data: priceRow, error: priceErr } = await supabaseAdmin
    .from("billing_plan_prices")
    .select("provider_price_id, status")
    .eq("plan_id", plan.id)
    .eq("provider", "stripe")
    .eq("interval", interval)
    .eq("status", "active")
    .maybeSingle();
  if (priceErr) throw new BillingProviderError("provider_error", `price lookup failed: ${priceErr.message}`);
  if (!priceRow?.provider_price_id) {
    throw new BillingProviderError("not_configured", `no active Stripe price for plan="${planCode}" interval="${interval}"`);
  }
  return priceRow.provider_price_id;
}

// Look up an existing Stripe customer id for the org — checkout MUST reuse
// the same customer across sessions to keep subscriptions and portal access
// coherent. Falls back to creating one on demand.
async function resolveOrCreateCustomer(
  cfg: StripeConfig,
  organizationId: string,
  email?: string,
): Promise<string> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: sub } = await supabaseAdmin
    .from("organization_subscriptions")
    .select("provider_customer_id, provider_environment")
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (sub?.provider_customer_id && sub.provider_environment === cfg.environment) {
    return sub.provider_customer_id;
  }
  const customer = await stripeFetch<{ id: string }>(cfg, "/v1/customers", {
    method: "POST",
    body: {
      email,
      "metadata[organization_id]": organizationId,
      "metadata[environment]": cfg.environment,
    },
    idempotencyKey: `org:${organizationId}:customer:${cfg.environment}`,
  });
  return customer.id;
}

// ---------------------------------------------------------------------------
// Provider implementation

export function createStripeProvider(): BillingProvider {
  const cfg = resolveConfig();

  return {
    code: "stripe",
    environment: cfg.environment,

    async verifyWebhook(rawBody, headers): Promise<VerifiedWebhook> {
      await verifyStripeSignature(rawBody, headers, cfg.webhookSecret);
      let parsed: any;
      try {
        parsed = JSON.parse(rawBody);
      } catch {
        throw new BillingProviderError("provider_error", "webhook body is not valid JSON");
      }
      const id = parsed?.id;
      const type = parsed?.type;
      const created = parsed?.created;
      if (!id || !type) throw new BillingProviderError("provider_error", "webhook missing id or type");
      return {
        providerEventId: String(id),
        eventType: String(type),
        occurredAt: created ? new Date(Number(created) * 1000).toISOString() : new Date().toISOString(),
        payload: parsed,
      };
    },

    normalizeSubscription(raw): NormalizedSubscription {
      return normalizeStripeSubscription(raw, cfg.environment);
    },

    async getSubscription(id): Promise<NormalizedSubscription | null> {
      try {
        const res = await stripeFetch<unknown>(cfg, `/v1/subscriptions/${encodeURIComponent(id)}`);
        return normalizeStripeSubscription(res, cfg.environment);
      } catch (err) {
        if (err instanceof BillingProviderError && err.code === "not_found") return null;
        throw err;
      }
    },

    async createCheckout(params: CheckoutParams): Promise<CheckoutResult> {
      const priceId = await resolvePriceId(params.planCode, params.interval);
      const customerId = await resolveOrCreateCustomer(cfg, params.organizationId, params.customerEmail);
      const session = await stripeFetch<{ id: string; url: string | null }>(cfg, "/v1/checkout/sessions", {
        method: "POST",
        body: {
          mode: "subscription",
          customer: customerId,
          success_url: params.successUrl,
          cancel_url: params.cancelUrl,
          "line_items[0][price]": priceId,
          "line_items[0][quantity]": 1,
          "subscription_data[metadata][organization_id]": params.organizationId,
          "subscription_data[metadata][plan_code]": params.planCode,
          "metadata[organization_id]": params.organizationId,
          "metadata[plan_code]": params.planCode,
          client_reference_id: params.organizationId,
          allow_promotion_codes: "true",
        },
        idempotencyKey: `checkout:${params.organizationId}:${priceId}:${params.actorUserId}`,
      });
      return {
        provider: "stripe",
        checkoutUrl: session.url,
        transactionId: session.id,
        providerPriceId: priceId,
        environment: cfg.environment,
      };
    },

    async createCustomerPortalSession(params: PortalParams): Promise<PortalResult> {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: sub } = await supabaseAdmin
        .from("organization_subscriptions")
        .select("provider_customer_id, provider_environment")
        .eq("organization_id", params.organizationId)
        .maybeSingle();
      if (!sub?.provider_customer_id) {
        throw new BillingProviderError("not_found", "no Stripe customer for this organization");
      }
      if (sub.provider_environment && sub.provider_environment !== cfg.environment) {
        throw new BillingProviderError("provider_error", "customer belongs to a different Stripe environment");
      }
      const portal = await stripeFetch<{ url: string }>(cfg, "/v1/billing_portal/sessions", {
        method: "POST",
        body: { customer: sub.provider_customer_id, return_url: params.returnUrl },
      });
      return { provider: "stripe", url: portal.url };
    },

    async cancelSubscription(id, opts): Promise<void> {
      if (opts.atPeriodEnd) {
        await stripeFetch(cfg, `/v1/subscriptions/${encodeURIComponent(id)}`, {
          method: "POST",
          body: { cancel_at_period_end: "true" },
        });
      } else {
        await stripeFetch(cfg, `/v1/subscriptions/${encodeURIComponent(id)}`, { method: "DELETE" });
      }
    },

    async updateSubscription(id, opts): Promise<NormalizedSubscription> {
      const current = await stripeFetch<StripeSubscriptionShape>(cfg, `/v1/subscriptions/${encodeURIComponent(id)}`);
      const itemId = current.items?.data?.[0] && (current.items.data[0] as any).id;
      if (!itemId) throw new BillingProviderError("provider_error", "subscription has no items to update");
      const res = await stripeFetch<unknown>(cfg, `/v1/subscriptions/${encodeURIComponent(id)}`, {
        method: "POST",
        body: {
          "items[0][id]": itemId,
          "items[0][price]": opts.providerPriceId,
          proration_behavior: "create_prorations",
        },
      });
      return normalizeStripeSubscription(res, cfg.environment);
    },
  };
}

// ---------------------------------------------------------------------------
// Test-only exports

export const __testing = {
  mapStatus,
  normalizeStripeSubscription,
  verifyStripeSignature,
  toFormBody,
  unixToIso,
};
