// Phase 6 · Stripe webhook receiver.
//
// This endpoint is the ONLY authoritative source for activating or mutating
// paid subscription entitlements. The Checkout success page never activates
// a subscription — it only redirects the user; entitlement changes happen
// here once Stripe delivers `checkout.session.completed` /
// `customer.subscription.*` events.
//
// Security:
//   - Reads the RAW request body BEFORE parsing (required for HMAC).
//   - Verifies the signature via the Stripe adapter (timing-safe compare +
//     replay-window guard).
//   - Idempotency: writes billing_provider_events with UNIQUE(provider,
//     provider_event_id) — duplicate deliveries no-op.
//   - Ordering: last_event_at / last_event_id on organization_subscriptions
//     ensures out-of-order events are ignored.

import { createFileRoute } from "@tanstack/react-router";
import { getActiveBillingProvider } from "@/lib/billing/providers/registry.server";
import { BillingProviderError, type NormalizedSubscription } from "@/lib/billing/providers/types";

// Event types we currently act on. Everything else is stored (for audit)
// then acknowledged with 200 so Stripe does not retry.
const ACTED_EVENTS = new Set<string>([
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.trial_will_end",
  "customer.subscription.paused",
  "customer.subscription.resumed",
  "invoice.payment_succeeded",
  "invoice.payment_failed",
  "customer.updated",
]);

export const Route = createFileRoute("/api/public/billing/stripe/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // Read RAW body first — signature verification requires the exact
        // bytes Stripe signed.
        const rawBody = await request.text();

        let provider;
        try {
          provider = await getActiveBillingProvider();
        } catch (err) {
          const msg = err instanceof Error ? err.message : "provider unavailable";
          return new Response(`billing provider not configured: ${msg}`, { status: 503 });
        }

        let verified;
        try {
          verified = await provider.verifyWebhook(rawBody, request.headers);
        } catch (err) {
          if (err instanceof BillingProviderError && err.code === "invalid_signature") {
            return new Response("invalid signature", { status: 401 });
          }
          return new Response("verification failed", { status: 400 });
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

        // Idempotency: record-first, act only when the insert succeeds.
        const { data: inserted, error: insertErr } = await supabaseAdmin
          .from("billing_provider_events")
          .insert({
            provider: provider.code,
            provider_event_id: verified.providerEventId,
            event_type: verified.eventType,
            event_created_at: verified.occurredAt,
            payload: verified.payload as any,
            status: "received",
          } as any)
          .select("id")
          .maybeSingle();

        // Duplicate delivery — ack.
        if (insertErr && !/duplicate|unique/i.test(insertErr.message)) {
          console.error("stripe webhook: event insert failed", insertErr.message);
          return new Response("internal error", { status: 500 });
        }

        let eventId: string | null = (inserted as any)?.id ?? null;
        if (!eventId) {
          // The event row already exists. If the original attempt failed (or
          // the process died before acting), Stripe's retry must reprocess
          // the stored event — otherwise it is permanently lost behind the
          // UNIQUE(provider, provider_event_id) constraint.
          const { data: existing } = await supabaseAdmin
            .from("billing_provider_events")
            .select("id, status")
            .eq("provider", provider.code)
            .eq("provider_event_id", verified.providerEventId)
            .maybeSingle();
          if (!existing || ((existing as any).status !== "failed" && (existing as any).status !== "received")) {
            return new Response("duplicate", { status: 200 });
          }
          eventId = String((existing as any).id);
        }

        if (ACTED_EVENTS.has(verified.eventType)) {
          try {
            await handleEvent(provider.code, verified, provider.normalizeSubscription.bind(provider));
            await supabaseAdmin
              .from("billing_provider_events")
              .update({ processed_at: new Date().toISOString(), status: "processed" } as any)
              .eq("id", eventId);
          } catch (err) {
            console.error("stripe webhook: handler failed", err);
            await supabaseAdmin
              .from("billing_provider_events")
              .update({ status: "failed", error: err instanceof Error ? err.message : String(err) } as any)
              .eq("id", eventId);
            // Return 500 so Stripe retries.
            return new Response("handler failed", { status: 500 });
          }
        } else {
          // Stored for audit but not acted on.
          await supabaseAdmin
            .from("billing_provider_events")
            .update({ processed_at: new Date().toISOString(), status: "ignored" } as any)
            .eq("id", eventId);
        }


        return new Response("ok", { status: 200 });
      },
    },
  },
});

// ---------------------------------------------------------------------------
// Event handling — writes a snapshot of the current subscription state.
// The webhook is the ONLY writer of paid entitlement rows.

async function handleEvent(
  providerCode: string,
  verified: { providerEventId: string; eventType: string; occurredAt: string; payload: any },
  normalize: (raw: unknown) => NormalizedSubscription,
) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const obj = verified.payload?.data?.object;
  if (!obj) return;

  // Resolve subscription payload depending on event shape.
  let subRaw: any = null;
  if (verified.eventType.startsWith("customer.subscription.")) {
    subRaw = obj;
  } else if (verified.eventType === "checkout.session.completed") {
    // Load the created subscription so we normalize a canonical shape.
    const subId = obj.subscription;
    if (!subId) return;
    // Small local import to avoid a top-level circular graph.
    const { getActiveBillingProvider } = await import("@/lib/billing/providers/registry.server");
    const p = await getActiveBillingProvider();
    const norm = await p.getSubscription(String(subId));
    if (!norm) return;
    await upsertSubscription(supabaseAdmin, providerCode, norm, verified, obj.client_reference_id ?? obj.metadata?.organization_id ?? null);
    return;
  } else if (verified.eventType.startsWith("invoice.")) {
    const subId = obj.subscription;
    if (!subId) return;
    const { getActiveBillingProvider } = await import("@/lib/billing/providers/registry.server");
    const p = await getActiveBillingProvider();
    const norm = await p.getSubscription(String(subId));
    if (!norm) return;
    await upsertSubscription(supabaseAdmin, providerCode, norm, verified, null);
    return;
  } else if (verified.eventType === "customer.updated") {
    // Nothing to upsert into org_subscriptions from a bare customer update.
    return;
  }

  if (!subRaw) return;
  const norm = normalize(subRaw);
  await upsertSubscription(supabaseAdmin, providerCode, norm, verified, subRaw?.metadata?.organization_id ?? null);
}

async function upsertSubscription(
  supabaseAdmin: any,
  providerCode: string,
  norm: NormalizedSubscription,
  verified: { providerEventId: string; occurredAt: string },
  orgIdHint: string | null,
) {
  // Locate the organization: prefer the metadata hint (present on newly
  // created subscriptions), fall back to matching by provider_customer_id.
  let organizationId: string | null = orgIdHint;
  if (!organizationId) {
    const { data: existing } = await supabaseAdmin
      .from("organization_subscriptions")
      .select("organization_id")
      .eq("provider", providerCode)
      .eq("provider_customer_id", norm.providerCustomerId)
      .eq("provider_environment", norm.environment)
      .maybeSingle();
    if (existing) organizationId = existing.organization_id;
  }
  if (!organizationId) {
    console.error("stripe webhook: could not resolve organization for subscription", norm.providerSubscriptionId);
    return;
  }

  // Resolve plan_id from provider_price_id (server-authoritative). If the
  // price isn't in our catalog we still record the subscription against the
  // organization's current plan to avoid dropping state.
  let planId: string | null = null;
  if (norm.providerPriceId) {
    const { data: priceRow } = await supabaseAdmin
      .from("billing_plan_prices")
      .select("plan_id")
      .eq("provider", providerCode)
      .eq("provider_price_id", norm.providerPriceId)
      .maybeSingle();
    planId = priceRow?.plan_id ?? null;
  }
  if (!planId) {
    const { data: existingSub } = await supabaseAdmin
      .from("organization_subscriptions")
      .select("plan_id")
      .eq("organization_id", organizationId)
      .maybeSingle();
    planId = existingSub?.plan_id ?? null;
  }
  if (!planId) {
    // Fallback: internal plan so the row satisfies NOT NULL; a follow-up
    // event will correct it once the price is registered in the catalog.
    const { data: internal } = await supabaseAdmin
      .from("billing_plans")
      .select("id")
      .eq("code", "internal")
      .maybeSingle();
    planId = internal?.id ?? null;
  }
  if (!planId) {
    console.error("stripe webhook: no plan_id could be resolved for org", organizationId);
    return;
  }

  // Ordering guard + upsert in ONE atomic statement: the RPC applies the
  // write only when the stored last_event_at is not newer than this event,
  // so concurrent out-of-order Stripe deliveries cannot regress the
  // mirrored subscription state (the previous SELECT-then-upsert raced).
  const { error: applyErr } = await supabaseAdmin.rpc("billing_apply_subscription_event", {
    _org: organizationId,
    _plan: planId,
    _provider: providerCode,
    _provider_subscription_id: norm.providerSubscriptionId,
    _provider_customer_id: norm.providerCustomerId,
    _provider_price_id: norm.providerPriceId,
    _provider_environment: norm.environment,
    _status: norm.status,
    _current_period_start: norm.currentPeriodStart,
    _current_period_end: norm.currentPeriodEnd,
    _trial_start: norm.trialStart,
    _trial_end: norm.trialEnd,
    _cancel_at_period_end: norm.cancelAtPeriodEnd,
    _canceled_at: norm.canceledAt,
    _event_at: verified.occurredAt,
    _event_id: verified.providerEventId,
  });
  if (applyErr) throw applyErr;

}
