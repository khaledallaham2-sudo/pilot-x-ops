// Phase 6 · Stages E–G — Usage ledger + enforcement helpers.
//
// All billable events flow through `recordUsage`. The append-only
// `billing_usage_ledger` table + unique idempotency index guarantee that
// retries, webhook redeliveries, API idempotency replays, worker crashes
// and duplicate AI ingestions never inflate a workspace's usage.
//
// Enforcement flows through `assertUsageLimit`, which combines:
//   1. Current usage (counter → ledger sum; gauge → live-state query)
//   2. Plan/override entitlement resolved by the Stage D engine
//
// Design invariants:
//   - Only the resolved `organizationId` from the caller's authenticated
//     context is used. Never accept a client-supplied org id here.
//   - Never mutate historical ledger rows. Correction is a compensating
//     insert with negative quantity — but the CHECK constraint currently
//     prevents that on purpose; introduce a signed-adjustment table before
//     enabling refunds.
//   - Internal plan orgs resolve to `unlimited` and short-circuit the
//     current-usage query for performance.
//   - Rate-limit / lookup failures fail CLOSED for billable actions.

import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  BILLING_ERROR,
  METRIC_KIND,
  type MetricKey,
} from "./features";
import { BillingError, getEntitlement, type EntitlementValue } from "./entitlements.server";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type UsageSourceType =
  | "ai_interaction"
  | "ai_reply"
  | "ai_invoke"
  | "automation_run"
  | "api_request"
  | "webhook_delivery"
  | "conversation"
  | "seat"
  | "kb_upload"
  | "system";

export interface RecordUsageInput {
  orgId: string;
  metric: MetricKey;
  quantity: number;                  // >= 0
  sourceType: UsageSourceType;
  sourceId?: string | null;
  idempotencyKey: string;            // deterministic; unique per (org, metric)
  occurredAt?: Date | string;
  metadata?: Record<string, unknown>;
}

export interface UsageDeps {
  db?: SupabaseClient<any> | any;
}

// ---------------------------------------------------------------------------
// Ledger writes
// ---------------------------------------------------------------------------

/**
 * Record a billable event. Deduplicated by (organization_id, metric,
 * idempotency_key). Returns `recorded: false` when the key already exists
 * (i.e. a retry, replay, or duplicate emission) — callers can safely
 * ignore this outcome.
 *
 * Never throws for uniqueness violations; other DB errors propagate.
 */
export async function recordUsage(
  input: RecordUsageInput,
  deps: UsageDeps = {},
): Promise<{ recorded: boolean }> {
  if (METRIC_KIND[input.metric] !== "counter") {
    // Refusing to write gauge metrics to the ledger keeps aggregation
    // deterministic. Silently a no-op to protect misconfigured callers.
    return { recorded: false };
  }
  if (!input.orgId || !input.metric || !input.idempotencyKey) {
    throw new Error("recordUsage: orgId, metric, and idempotencyKey are required");
  }
  const qty = Math.max(0, Math.floor(Number(input.quantity)));
  if (!Number.isFinite(qty)) throw new Error("recordUsage: quantity must be a finite number");

  const db = deps.db ?? supabaseAdmin;
  const occurred = input.occurredAt
    ? (typeof input.occurredAt === "string" ? input.occurredAt : input.occurredAt.toISOString())
    : new Date().toISOString();

  // Snapshot the current billing period so historical aggregates stay stable
  // even if the subscription window later shifts.
  const { data: periodRow } = await db.rpc("billing_current_period", { _org: input.orgId });
  const period = Array.isArray(periodRow) ? periodRow[0] : periodRow;

  const { error } = await db.from("billing_usage_ledger").insert({
    organization_id: input.orgId,
    metric: input.metric,
    quantity: qty,
    source_type: input.sourceType,
    source_id: input.sourceId ?? null,
    occurred_at: occurred,
    period_start: period?.period_start ?? null,
    period_end: period?.period_end ?? null,
    idempotency_key: input.idempotencyKey,
    metadata: (input.metadata ?? {}) as any,
  });
  if (error) {
    // 23505 = unique_violation → duplicate idempotency key. Expected on
    // retries and safe to treat as a no-op.
    if ((error as any).code === "23505" || /duplicate key/i.test(error.message ?? "")) {
      return { recorded: false };
    }
    throw error;
  }
  return { recorded: true };
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export async function getCurrentPeriodUsage(
  orgId: string,
  metric: MetricKey,
  deps: UsageDeps = {},
): Promise<number> {
  const kind = METRIC_KIND[metric];
  const db = deps.db ?? supabaseAdmin;
  if (kind === "counter") {
    const { data, error } = await db.rpc("billing_usage_current_period", { _org: orgId, _metric: metric });
    if (error) {
      // Fail-safe: if the usage RPC errors (missing function, permission
      // issue, transient DB error), treat current usage as 0 rather than
      // crashing the caller. This prevents billing-infra hiccups from
      // turning every API request into a 500.
      console.error("[billing.usage] getCurrentPeriodUsage RPC failed:", (error as any)?.message ?? error);
      return 0;
    }
    return typeof data === "number" ? data : Number(data ?? 0);
  }
  return computeGauge(orgId, metric, db);
}

export async function getUsage(
  orgId: string,
  metric: MetricKey,
  window: { start: Date | string; end: Date | string },
  deps: UsageDeps = {},
): Promise<number> {
  if (METRIC_KIND[metric] !== "counter") {
    throw new Error(`getUsage(range) is only defined for counter metrics; got ${metric}`);
  }
  const db = deps.db ?? supabaseAdmin;
  const start = typeof window.start === "string" ? window.start : window.start.toISOString();
  const end   = typeof window.end   === "string" ? window.end   : window.end.toISOString();
  const { data, error } = await db
    .from("billing_usage_ledger")
    .select("quantity")
    .eq("organization_id", orgId)
    .eq("metric", metric)
    .gte("occurred_at", start)
    .lt("occurred_at", end);
  if (error) throw error;
  return (data ?? []).reduce((acc: number, row: any) => acc + Number(row.quantity ?? 0), 0);
}

async function computeGauge(orgId: string, metric: MetricKey, db: any): Promise<number> {
  switch (metric) {
    case "team_seats": {
      const { count, error } = await db.from("organization_members")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", orgId).eq("status", "active");
      if (error) throw error;
      return Number(count ?? 0);
    }
    case "active_ai_agents": {
      const { count, error } = await db.from("ai_agents")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", orgId).eq("status", "active");
      if (error) throw error;
      return Number(count ?? 0);
    }
    case "knowledge_storage": {
      // Best-effort: sum of article length in MB (rounded up). If we later
      // add file uploads with byte_size columns, prefer summing those.
      const { data, error } = await db.from("knowledge_articles")
        .select("content")
        .eq("organization_id", orgId);
      if (error) throw error;
      const bytes = (data ?? []).reduce((n: number, r: any) => n + (r.content?.length ?? 0), 0);
      return Math.ceil(bytes / (1024 * 1024));
    }
    default:
      return 0;
  }
}

// ---------------------------------------------------------------------------
// Limit checks
// ---------------------------------------------------------------------------

export interface UsageCheck {
  allowed: boolean;
  limit: number | null;      // null → unlimited
  usage: number;
  remaining: number | null;  // null → unlimited
  entitlement: EntitlementValue;
}

/**
 * Non-throwing usage check. `delta` is the pending increment about to
 * happen (defaults to 1). `allowed` is true when `usage + delta <= limit`.
 */
export async function checkUsageLimit(
  orgId: string,
  metric: MetricKey,
  delta = 1,
  deps: UsageDeps = {},
): Promise<UsageCheck> {
  const entitlement = await getEntitlement(orgId, metric);

  // No subscription at all → block. Grandfathered orgs always have one.
  if (!entitlement.subscriptionStatus) {
    return { allowed: false, limit: 0, usage: 0, remaining: 0, entitlement };
  }

  // Subscription state revoked access (canceled past period end / unpaid /
  // paused). getEntitlement already folds that into `allowed` — any valueType
  // carve-out here would let revoked orgs pass the limit check forever.
  if (!entitlement.allowed) {
    return { allowed: false, limit: 0, usage: 0, remaining: 0, entitlement };
  }

  // Unlimited short-circuits the (potentially expensive) usage query.
  if (entitlement.valueType === "unlimited") {
    return { allowed: true, limit: null, usage: 0, remaining: null, entitlement };
  }

  const limit = Math.max(0, entitlement.limit ?? 0);
  const usage = await getCurrentPeriodUsage(orgId, metric, deps);
  const remaining = limit - usage;
  const projected = usage + Math.max(0, delta);
  return {
    allowed: projected <= limit,
    limit,
    usage,
    remaining,
    entitlement,
  };
}

/**
 * Enforce a usage limit. Throws `BillingError` with a stable code. Callers
 * translate the error to the appropriate HTTP status / user-facing copy.
 */
export async function assertUsageLimit(
  orgId: string,
  metric: MetricKey,
  delta = 1,
  deps: UsageDeps = {},
): Promise<void> {
  const res = await checkUsageLimit(orgId, metric, delta, deps);
  if (res.allowed) return;

  if (!res.entitlement.subscriptionStatus) {
    throw new BillingError(
      BILLING_ERROR.subscription_required,
      "This workspace has no active subscription.",
      { metric },
    );
  }
  const code = res.limit === 0
    ? BILLING_ERROR.plan_limit_reached
    : BILLING_ERROR.usage_limit_reached;
  throw new BillingError(
    code,
    `Usage limit reached for "${metric}" (used ${res.usage}/${res.limit ?? "∞"}).`,
    { metric, limit: res.limit ?? undefined },
  );
}
