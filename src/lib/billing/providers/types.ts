// Phase 6 · Paddle Stage 1 — provider-agnostic billing interface.
//
// Product code MUST NOT import Paddle SDK types directly. Everything flows
// through this interface so we can swap providers (Stripe, manual invoice,
// etc.) without touching the entitlement engine.
//
// Design invariants:
//   - Every method takes `organizationId` from a server-authoritative
//     context; providers never trust client-supplied identifiers.
//   - `verifyWebhook` is called with the RAW request body BEFORE parsing.
//   - `normalizeSubscription` converts provider status → the small internal
//     status vocabulary in subscription-policy.ts.

import type { SubscriptionStatus } from "@/lib/billing/subscription-policy";

export type BillingInterval = "month" | "year";
export type BillingEnvironment = "sandbox" | "production";
export type ProviderCode = "paddle" | "stripe" | "internal" | "manual";

export interface CheckoutParams {
  organizationId: string;
  actorUserId: string;
  planCode: string;                 // OpsPilot plan code (trusted server-side)
  interval: BillingInterval;
  successUrl: string;
  cancelUrl: string;
  customerEmail?: string;
}

export interface CheckoutResult {
  provider: ProviderCode;
  /** Provider-hosted URL, or null when the provider uses an inline SDK. */
  checkoutUrl: string | null;
  /** Opaque token used by the provider's inline SDK (e.g. Paddle.js). */
  transactionId?: string;
  providerPriceId: string;
  environment: BillingEnvironment;
}

export interface PortalParams {
  organizationId: string;
  actorUserId: string;
  returnUrl: string;
}

export interface PortalResult {
  provider: ProviderCode;
  url: string;
  /** Expiry hint in seconds; adapters MUST NOT persist the URL. */
  expiresIn?: number;
}

export interface NormalizedSubscription {
  providerSubscriptionId: string;
  providerCustomerId: string;
  providerPriceId: string | null;
  status: SubscriptionStatus;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  trialStart: string | null;
  trialEnd: string | null;
  cancelAtPeriodEnd: boolean;
  canceledAt: string | null;
  environment: BillingEnvironment;
  /** Raw provider status for audit / debugging only. */
  rawStatus: string;
}

export interface VerifiedWebhook {
  providerEventId: string;
  eventType: string;
  occurredAt: string;         // ISO — provider timestamp for ordering
  payload: unknown;           // parsed JSON (only after signature verify)
}

export interface BillingProvider {
  readonly code: ProviderCode;
  readonly environment: BillingEnvironment;

  createCheckout(params: CheckoutParams): Promise<CheckoutResult>;
  createCustomerPortalSession(params: PortalParams): Promise<PortalResult>;

  getSubscription(providerSubscriptionId: string): Promise<NormalizedSubscription | null>;
  cancelSubscription?(providerSubscriptionId: string, opts: { atPeriodEnd: boolean }): Promise<void>;
  updateSubscription?(providerSubscriptionId: string, opts: { providerPriceId: string }): Promise<NormalizedSubscription>;

  /** Raw body + headers → verified event. MUST NOT parse before verifying. */
  verifyWebhook(rawBody: string, headers: Headers): Promise<VerifiedWebhook>;

  /** Provider-shaped subscription payload → internal normalized model. */
  normalizeSubscription(providerSubscription: unknown): NormalizedSubscription;
}

export class BillingProviderError extends Error {
  code: "not_configured" | "not_supported" | "invalid_signature" | "provider_error" | "not_found";
  constructor(code: BillingProviderError["code"], message: string) {
    super(message);
    this.code = code;
  }
}
