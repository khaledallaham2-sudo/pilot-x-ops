// Server-only registry for billing provider adapters. Keep this file thin —
// individual adapters live in their own files so unused providers stay out
// of the graph until requested.

import { BillingProviderError, type BillingProvider, type ProviderCode } from "./types";

let _paddleInstance: BillingProvider | null = null;

export async function getBillingProvider(code: ProviderCode): Promise<BillingProvider> {
  if (code === "paddle") {
    if (!_paddleInstance) {
      const { createPaddleProvider } = await import("./paddle.server");
      _paddleInstance = createPaddleProvider();
    }
    return _paddleInstance;
  }
  throw new BillingProviderError("not_supported", `Billing provider "${code}" is not implemented`);
}

/** Reset cached instances — test-only helper. */
export function __resetBillingProvidersForTests(): void {
  _paddleInstance = null;
}
