// Phase 6 · Billing server functions — checkout, portal, overview.
//
// The Stripe webhook is the ONLY authoritative writer of paid subscription
// entitlement state. These functions initiate flows and return read-only
// snapshots; they do NOT flip status locally.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { BillingProviderError } from "@/lib/billing/providers/types";

// ---------------------------------------------------------------------------
// Helpers — must live inside handlers to avoid client-bundle leakage of
// service-role code.

async function assertOrgAdmin(context: any, organizationId: string) {
  const { data, error } = await context.supabase
    .from("organization_members")
    .select("role")
    .eq("organization_id", organizationId)
    .eq("user_id", context.userId)
    .maybeSingle();
  if (error) throw new Error("membership lookup failed");
  if (!data) throw new Error("not a member of this organization");
  if (!["owner", "admin"].includes(String(data.role))) {
    throw new Error("only owners or admins can manage billing");
  }
}

// ---------------------------------------------------------------------------
// Overview — plans + current subscription snapshot.

export const getBillingOverview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ organizationId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertOrgAdmin(context, data.organizationId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const [{ data: plans }, { data: prices }, { data: sub }] = await Promise.all([
      supabaseAdmin
        .from("billing_plans")
        .select("id, code, name, description, tier, is_public")
        .eq("status", "active")
        .eq("is_public", true)
        .order("tier"),
      supabaseAdmin
        .from("billing_plan_prices")
        .select("id, plan_id, provider, interval, unit_amount, currency, provider_price_id, status")
        .eq("provider", "stripe")
        .eq("status", "active"),
      supabaseAdmin
        .from("organization_subscriptions")
        .select("plan_id, status, provider, provider_environment, current_period_end, cancel_at_period_end, trial_end")
        .eq("organization_id", data.organizationId)
        .maybeSingle(),
    ]);

    return {
      plans: plans ?? [],
      prices: prices ?? [],
      subscription: sub ?? null,
    };
  });

// ---------------------------------------------------------------------------
// Checkout — returns a hosted Stripe Checkout URL. The client redirects.

export const createBillingCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        organizationId: z.string().uuid(),
        planCode: z.string().min(1),
        interval: z.enum(["month", "year"]),
        successUrl: z.string().url(),
        cancelUrl: z.string().url(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertOrgAdmin(context, data.organizationId);
    const { getActiveBillingProvider } = await import("@/lib/billing/providers/registry.server");
    const provider = await getActiveBillingProvider();

    // Plan switch on a live provider subscription must UPDATE it in place —
    // opening a second Checkout session would bill the org twice.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: existingSub } = await supabaseAdmin
      .from("organization_subscriptions")
      .select("provider, provider_subscription_id, provider_environment, status")
      .eq("organization_id", data.organizationId)
      .maybeSingle();
    if (
      existingSub?.provider_subscription_id &&
      existingSub.provider === provider.code &&
      (!existingSub.provider_environment || existingSub.provider_environment === provider.environment) &&
      ["active", "trialing", "past_due"].includes(String(existingSub.status)) &&
      provider.updateSubscription
    ) {
      try {
        const { resolvePriceId } = await import("@/lib/billing/providers/stripe.server");
        const providerPriceId = await resolvePriceId(data.planCode, data.interval);
        await provider.updateSubscription(existingSub.provider_subscription_id, { providerPriceId });
        return { url: null };
      } catch (err) {
        if (err instanceof BillingProviderError) throw new Error(err.message);
        throw err;
      }
    }

    // Pull the actor's email for the customer record.
    const { data: profile } = await context.supabase
      .from("profiles")
      .select("email")
      .eq("id", context.userId)
      .maybeSingle();

    try {
      const result = await provider.createCheckout({
        organizationId: data.organizationId,
        actorUserId: context.userId,
        planCode: data.planCode,
        interval: data.interval,
        successUrl: data.successUrl,
        cancelUrl: data.cancelUrl,
        customerEmail: profile?.email ?? undefined,
      });
      return { url: result.checkoutUrl };
    } catch (err) {
      if (err instanceof BillingProviderError) throw new Error(err.message);
      throw err;
    }
  });

// ---------------------------------------------------------------------------
// Portal — returns a Stripe Customer Portal URL. Requires an existing
// subscription so a customer id is on file.

export const createBillingPortal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        organizationId: z.string().uuid(),
        returnUrl: z.string().url(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertOrgAdmin(context, data.organizationId);
    const { getActiveBillingProvider } = await import("@/lib/billing/providers/registry.server");
    const provider = await getActiveBillingProvider();
    try {
      const result = await provider.createCustomerPortalSession({
        organizationId: data.organizationId,
        actorUserId: context.userId,
        returnUrl: data.returnUrl,
      });
      return { url: result.url };
    } catch (err) {
      if (err instanceof BillingProviderError) throw new Error(err.message);
      throw err;
    }
  });
