// Phase 6 · Stage D — server-side entitlement engine.
//
// Single source of truth for authorization decisions tied to billing.
// Every place that must gate a feature or a usage-limited action calls
// through here. UI-only hiding is NEVER sufficient.
//
// Design invariants:
//   - Only the resolved `organizationId` from the caller's authenticated
//     context is used. Never accept an org id from the client for
//     entitlement checks.
//   - Plan / override lookups run through the SECURITY DEFINER function
//     `billing_effective_entitlement` (member-of-org enforced in SQL).
//   - Subscription-state gating (trialing/active/past_due/etc.) is applied
//     here so we can evolve policy without redeploying migrations.
//   - All entitlement failures throw a `BillingError` with a stable code
//     from BILLING_ERROR so callers (API, server fns, UI) render
//     consistent errors.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  BILLING_ERROR,
  type BillingErrorCode,
  type BooleanFeatureKey,
  type MetricKey,
} from "./features";
import { grantsAccess, type SubscriptionSnapshot, type SubscriptionStatus } from "./subscription-policy";

// ---------------------------------------------------------------------------

export class BillingError extends Error {
  code: BillingErrorCode;
  feature?: string;
  metric?: string;
  limit?: number;
  constructor(code: BillingErrorCode, message: string, extra?: { feature?: string; metric?: string; limit?: number }) {
    super(message);
    this.code = code;
    this.feature = extra?.feature;
    this.metric = extra?.metric;
    this.limit = extra?.limit;
  }
}

export interface EntitlementValue {
  /** `false` when the current subscription state does not grant access at all. */
  allowed: boolean;
  /** For boolean features: whether the plan/override includes it. */
  boolValue: boolean | null;
  /** For numeric limits: the cap. `null` means "unlimited". */
  limit: number | null;
  valueType: "boolean" | "number" | "unlimited" | "none";
  source: "override" | "plan" | "none";
  planCode: string | null;
  subscriptionStatus: SubscriptionStatus | null;
}

// ---------------------------------------------------------------------------
// Subscription lookup — small enough to inline; cached per-request could
// be added later if this shows up on flame graphs.

async function loadSubscription(orgId: string): Promise<SubscriptionSnapshot | null> {
  const { data, error } = await supabaseAdmin
    .from("organization_subscriptions")
    .select("status, current_period_end, cancel_at_period_end, trial_end")
    .eq("organization_id", orgId)
    .maybeSingle();
  if (error || !data) return null;
  return data as unknown as SubscriptionSnapshot;
}

// ---------------------------------------------------------------------------
// Resolve entitlement (plan default + override) via the SECURITY DEFINER RPC.

async function loadRawEntitlement(orgId: string, featureKey: string) {
  const { data, error } = await supabaseAdmin.rpc("billing_effective_entitlement", {
    _org: orgId,
    _feature: featureKey,
  });
  if (error) return null;
  const row = Array.isArray(data) ? data[0] : data;
  return (row ?? null) as
    | { value_type: string | null; bool_value: boolean | null; num_value: number | null; source: string | null; plan_code: string | null; subscription_status: string | null }
    | null;
}

// ---------------------------------------------------------------------------
// Public API

/**
 * Read the effective entitlement for a feature/metric on an org. Does not
 * throw — callers can inspect `allowed` and `limit`.
 */
export async function getEntitlement(orgId: string, key: BooleanFeatureKey | MetricKey): Promise<EntitlementValue> {
  const [sub, raw] = await Promise.all([loadSubscription(orgId), loadRawEntitlement(orgId, key)]);
  const subStatus = (sub?.status ?? null) as SubscriptionStatus | null;
  const accessGranted = sub ? grantsAccess(sub) : false;

  if (!raw || !raw.value_type) {
    return {
      allowed: false,
      boolValue: null,
      limit: null,
      valueType: "none",
      source: "none",
      planCode: raw?.plan_code ?? null,
      subscriptionStatus: subStatus,
    };
  }

  const valueType = raw.value_type as EntitlementValue["valueType"];
  const boolValue = valueType === "boolean" ? Boolean(raw.bool_value) : null;
  const limit =
    valueType === "unlimited" ? null : valueType === "number" ? Number(raw.num_value ?? 0) : null;

  // For boolean features, "allowed" also requires the plan/override to be true.
  const featureAllowed = valueType === "boolean" ? Boolean(boolValue) : true;

  return {
    allowed: accessGranted && featureAllowed,
    boolValue,
    limit,
    valueType,
    source: (raw.source ?? "plan") as EntitlementValue["source"],
    planCode: raw.plan_code ?? null,
    subscriptionStatus: subStatus,
  };
}

/** Boolean helper for feature keys — never throws. */
export async function canUseFeature(orgId: string, feature: BooleanFeatureKey): Promise<boolean> {
  const ent = await getEntitlement(orgId, feature);
  return ent.allowed && ent.valueType === "boolean" && ent.boolValue === true;
}

/**
 * Assert access to a boolean feature. Throws a `BillingError` with a stable
 * error code that callers convert to the appropriate HTTP status /
 * user-facing message.
 */
export async function assertFeature(orgId: string, feature: BooleanFeatureKey): Promise<void> {
  const ent = await getEntitlement(orgId, feature);
  if (!ent.subscriptionStatus) {
    throw new BillingError(BILLING_ERROR.subscription_required, "This workspace has no active subscription.", { feature });
  }
  if (!ent.allowed) {
    // Distinguish "your plan does not include this" from "your subscription
    // state has revoked access" so the UI can surface accurate copy.
    if (ent.valueType === "boolean" && ent.boolValue === false) {
      throw new BillingError(BILLING_ERROR.feature_not_available, `Feature "${feature}" is not included in your current plan.`, { feature });
    }
    throw new BillingError(BILLING_ERROR.subscription_required, "Your subscription is not active.", { feature });
  }
}

/**
 * Check a numeric usage limit. Returns the effective limit + whether the
 * current usage is within it. Callers pass in `currentUsage` (Stage E/F
 * will add usage aggregation; for now callers compute counts themselves).
 *
 * `null` limit means unlimited. Any negative limit is treated as 0.
 */
export async function checkUsageLimit(
  orgId: string,
  metric: MetricKey,
  currentUsage: number,
): Promise<{ allowed: boolean; limit: number | null; usage: number; remaining: number | null }> {
  const ent = await getEntitlement(orgId, metric);
  if (!ent.subscriptionStatus) {
    return { allowed: false, limit: 0, usage: currentUsage, remaining: 0 };
  }
  // Subscription-state revocation applies to every value type — `allowed`
  // already folds it in, so carve-outs would let revoked orgs keep access.
  if (!ent.allowed) {
    return { allowed: false, limit: 0, usage: currentUsage, remaining: 0 };
  }
  if (ent.valueType === "unlimited") {
    return { allowed: true, limit: null, usage: currentUsage, remaining: null };
  }
  const limit = Math.max(0, ent.limit ?? 0);
  const remaining = limit - currentUsage;
  return { allowed: currentUsage < limit, limit, usage: currentUsage, remaining };
}

/**
 * Enforce a numeric usage limit. Throws when `currentUsage >= limit`.
 * `metric` is used to produce a stable error code + payload.
 */
export async function assertUsageLimit(orgId: string, metric: MetricKey, currentUsage: number): Promise<void> {
  const res = await checkUsageLimit(orgId, metric, currentUsage);
  if (res.allowed) return;
  const code = res.limit === 0 ? BILLING_ERROR.plan_limit_reached : BILLING_ERROR.usage_limit_reached;
  throw new BillingError(code, `Usage limit reached for "${metric}".`, { metric, limit: res.limit ?? undefined });
}
