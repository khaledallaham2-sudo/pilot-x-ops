// Server-only registry for billing provider adapters. Individual adapters
// live in their own files so unused providers stay out of the graph until
// requested. The active provider is chosen by BILLING_PROVIDER (defaults
// to "stripe" — the currently implemented commercial provider).

import { BillingProviderError, type BillingProvider, type ProviderCode } from "./types";

let _stripeInstance: BillingProvider | null = null;

export async function getBillingProvider(code: ProviderCode): Promise<BillingProvider> {
  if (code === "stripe") {
    if (!_stripeInstance) {
      const { createStripeProvider } = await import("./stripe.server");
      _stripeInstance = createStripeProvider();
    }
    return _stripeInstance;
  }
  throw new BillingProviderError("not_supported", `Billing provider "${code}" is not implemented`);
}

/** Resolve the active provider from BILLING_PROVIDER env (defaults to stripe). */
export async function getActiveBillingProvider(): Promise<BillingProvider> {
  const raw = (process.env.BILLING_PROVIDER ?? "stripe").toLowerCase() as ProviderCode;
  return getBillingProvider(raw);
}

/** Reset cached instances — test-only helper. */
export function __resetBillingProvidersForTests(): void {
  _stripeInstance = null;
}
