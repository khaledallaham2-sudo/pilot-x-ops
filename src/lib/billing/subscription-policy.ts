// Phase 6 · Stage C — normalized subscription-state policy.
//
// Pure functions: no I/O, no imports of server modules. Safe to unit-test
// and to reuse across engine + UI banner logic.

export type SubscriptionStatus =
  | "trialing" | "active" | "past_due" | "unpaid"
  | "canceled" | "incomplete" | "incomplete_expired"
  | "paused" | "internal";

export interface SubscriptionSnapshot {
  status: SubscriptionStatus;
  current_period_end: string | null;   // ISO
  cancel_at_period_end: boolean;
  trial_end: string | null;            // ISO
}

/** Does this subscription grant entitlements right now? */
export function grantsAccess(sub: SubscriptionSnapshot, now: Date = new Date()): boolean {
  switch (sub.status) {
    case "active":
      return withinPeriodEnd(sub, now);
    case "trialing":
      return !!sub.trial_end && new Date(sub.trial_end).getTime() > now.getTime();
    case "internal":
      return true;
    // Grace: past_due keeps access until period end so a failed retry does
    // not immediately black out an org that will succeed on the next attempt.
    case "past_due":
      return withinPeriodEnd(sub, now);
    // Canceled subscriptions retain access until the paid period ends.
    case "canceled":
      return withinPeriodEnd(sub, now);
    case "unpaid":
    case "incomplete":
    case "incomplete_expired":
    case "paused":
      return false;
    default:
      return false;
  }
}

function withinPeriodEnd(sub: SubscriptionSnapshot, now: Date): boolean {
  if (!sub.current_period_end) return false;
  return new Date(sub.current_period_end).getTime() > now.getTime();
}

/** UI-facing severity for banners. */
export function statusBanner(sub: SubscriptionSnapshot): "none" | "info" | "warn" | "block" {
  switch (sub.status) {
    case "active":
    case "internal":
      return sub.cancel_at_period_end ? "info" : "none";
    case "trialing":
      return "info";
    case "past_due":
      return "warn";
    case "unpaid":
    case "incomplete_expired":
    case "canceled":
    case "paused":
      return "block";
    case "incomplete":
      return "warn";
    default:
      return "none";
  }
}
