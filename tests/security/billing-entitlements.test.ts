// Phase 6 · Stages A–D unit tests. Pure logic only — the RPC + subscription
// I/O are integration-tested separately once Paddle is wired (Stage J).
import { describe, expect, it } from "bun:test";
import { grantsAccess, statusBanner, type SubscriptionSnapshot } from "@/lib/billing/subscription-policy";
import { BILLING_ERROR, FEATURES, METRICS } from "@/lib/billing/features";

function snap(partial: Partial<SubscriptionSnapshot>): SubscriptionSnapshot {
  return {
    status: "active",
    current_period_end: new Date(Date.now() + 86400_000).toISOString(),
    cancel_at_period_end: false,
    trial_end: new Date(Date.now() + 86400_000).toISOString(),
    ...partial,
  };
}

describe("subscription-policy · grantsAccess", () => {
  const future = new Date(Date.now() + 86400_000).toISOString();
  const past = new Date(Date.now() - 86400_000).toISOString();

  it("grants access for active / trialing / internal", () => {
    expect(grantsAccess(snap({ status: "active" }))).toBe(true);
    expect(grantsAccess(snap({ status: "trialing" }))).toBe(true);
    expect(grantsAccess(snap({ status: "internal" }))).toBe(true);
  });

  it("past_due keeps access within period end, blocks after", () => {
    expect(grantsAccess(snap({ status: "past_due", current_period_end: future }))).toBe(true);
    expect(grantsAccess(snap({ status: "past_due", current_period_end: past }))).toBe(false);
    expect(grantsAccess(snap({ status: "past_due", current_period_end: null }))).toBe(false);
  });

  it("canceled retains access until period end then blocks", () => {
    expect(grantsAccess(snap({ status: "canceled", current_period_end: future }))).toBe(true);
    expect(grantsAccess(snap({ status: "canceled", current_period_end: past }))).toBe(false);
  });

  it("unpaid / incomplete / paused always block", () => {
    for (const status of ["unpaid", "incomplete", "incomplete_expired", "paused"] as const) {
      expect(grantsAccess(snap({ status, current_period_end: future }))).toBe(false);
    }
  });
});

describe("subscription-policy · statusBanner", () => {
  it("returns none for a clean active plan and info if cancel_at_period_end", () => {
    expect(statusBanner(snap({ status: "active" }))).toBe("none");
    expect(statusBanner(snap({ status: "active", cancel_at_period_end: true }))).toBe("info");
  });

  it("warns for past_due, blocks for unpaid/canceled/paused", () => {
    expect(statusBanner(snap({ status: "past_due" }))).toBe("warn");
    expect(statusBanner(snap({ status: "unpaid" }))).toBe("block");
    expect(statusBanner(snap({ status: "canceled" }))).toBe("block");
    expect(statusBanner(snap({ status: "paused" }))).toBe("block");
  });
});

describe("features · registry integrity", () => {
  it("does not accidentally export mixed keys across FEATURES / METRICS", () => {
    for (const k of Object.keys(FEATURES)) {
      expect(k in METRICS).toBe(false);
    }
  });
  it("BILLING_ERROR exposes exactly the four documented codes", () => {
    expect(Object.values(BILLING_ERROR).sort()).toEqual([
      "feature_not_available",
      "plan_limit_reached",
      "subscription_required",
      "usage_limit_reached",
    ]);
  });
});
