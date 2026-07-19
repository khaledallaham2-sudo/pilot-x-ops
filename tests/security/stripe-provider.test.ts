// Phase 6 · Stripe adapter unit tests — pure logic (status mapping,
// signature verification, subscription normalization, form encoding).
// Provider I/O and DB triggers are covered by other suites.

import { describe, expect, it } from "bun:test";
import { createHmac } from "node:crypto";
import { __testing } from "@/lib/billing/providers/stripe.server";
import { BillingProviderError } from "@/lib/billing/providers/types";

const { mapStatus, normalizeStripeSubscription, verifyStripeSignature, toFormBody, unixToIso } = __testing;

describe("stripe · status mapping", () => {
  it("maps all documented Stripe statuses 1:1 to the internal vocabulary", () => {
    expect(mapStatus("active")).toBe("active");
    expect(mapStatus("trialing")).toBe("trialing");
    expect(mapStatus("past_due")).toBe("past_due");
    expect(mapStatus("canceled")).toBe("canceled");
    expect(mapStatus("unpaid")).toBe("unpaid");
    expect(mapStatus("incomplete")).toBe("incomplete");
    expect(mapStatus("incomplete_expired")).toBe("incomplete_expired");
    expect(mapStatus("paused")).toBe("paused");
  });
  it("falls back to incomplete for unknown provider status", () => {
    expect(mapStatus("weird_new_status")).toBe("incomplete");
    expect(mapStatus("")).toBe("incomplete");
  });
});

describe("stripe · normalizeSubscription", () => {
  it("extracts core fields and converts unix seconds to ISO", () => {
    const raw = {
      id: "sub_123",
      status: "active",
      customer: "cus_abc",
      current_period_start: 1_752_000_000,
      current_period_end: 1_754_678_400,
      cancel_at_period_end: true,
      items: { data: [{ id: "si_1", price: { id: "price_ABC" } }] },
    };
    const n = normalizeStripeSubscription(raw, "sandbox");
    expect(n.providerSubscriptionId).toBe("sub_123");
    expect(n.providerCustomerId).toBe("cus_abc");
    expect(n.providerPriceId).toBe("price_ABC");
    expect(n.status).toBe("active");
    expect(n.cancelAtPeriodEnd).toBe(true);
    expect(n.environment).toBe("sandbox");
    expect(n.rawStatus).toBe("active");
    expect(n.currentPeriodStart).toBe(new Date(1_752_000_000 * 1000).toISOString());
    expect(n.currentPeriodEnd).toBe(new Date(1_754_678_400 * 1000).toISOString());
  });
  it("handles missing optional fields", () => {
    const n = normalizeStripeSubscription(
      { id: "sub_x", status: "trialing", customer: "cus_x" },
      "production",
    );
    expect(n.providerPriceId).toBeNull();
    expect(n.currentPeriodStart).toBeNull();
    expect(n.cancelAtPeriodEnd).toBe(false);
    expect(n.canceledAt).toBeNull();
    expect(n.environment).toBe("production");
  });
  it("rejects malformed payloads", () => {
    expect(() => normalizeStripeSubscription({}, "sandbox")).toThrow(BillingProviderError);
    expect(() => normalizeStripeSubscription(null, "sandbox")).toThrow(BillingProviderError);
    expect(() => normalizeStripeSubscription({ id: "sub", status: "active" }, "sandbox")).toThrow(BillingProviderError);
  });
});

describe("stripe · webhook signature", () => {
  const secret = "whsec_test_" + "a".repeat(32);
  function sign(body: string, ts: number, s: string = secret): string {
    const h1 = createHmac("sha256", s).update(`${ts}.${body}`).digest("hex");
    return `t=${ts},v1=${h1}`;
  }

  it("accepts a valid signature", async () => {
    const body = JSON.stringify({ id: "evt_1", type: "customer.subscription.updated" });
    const ts = Math.floor(Date.now() / 1000);
    const headers = new Headers({ "stripe-signature": sign(body, ts) });
    await expect(verifyStripeSignature(body, headers, secret)).resolves.toBeUndefined();
  });

  it("accepts one of several v1 signatures (rotation)", async () => {
    const body = JSON.stringify({ id: "evt_2", type: "x" });
    const ts = Math.floor(Date.now() / 1000);
    const good = createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex");
    const bad = "0".repeat(good.length);
    const headers = new Headers({ "stripe-signature": `t=${ts},v1=${bad},v1=${good}` });
    await expect(verifyStripeSignature(body, headers, secret)).resolves.toBeUndefined();
  });

  it("rejects a tampered body", async () => {
    const body = JSON.stringify({ id: "evt_1", type: "x" });
    const ts = Math.floor(Date.now() / 1000);
    const headers = new Headers({ "stripe-signature": sign(body, ts) });
    await expect(verifyStripeSignature(body + "x", headers, secret)).rejects.toThrow(BillingProviderError);
  });

  it("rejects a stale timestamp (>5min)", async () => {
    const body = "{}";
    const ts = Math.floor(Date.now() / 1000) - 600;
    const headers = new Headers({ "stripe-signature": sign(body, ts) });
    await expect(verifyStripeSignature(body, headers, secret)).rejects.toThrow(/timestamp/);
  });

  it("rejects a wrong secret", async () => {
    const body = "{}";
    const ts = Math.floor(Date.now() / 1000);
    const headers = new Headers({ "stripe-signature": sign(body, ts, "different-secret") });
    await expect(verifyStripeSignature(body, headers, secret)).rejects.toThrow(/mismatch/);
  });

  it("rejects a missing or malformed header", async () => {
    await expect(verifyStripeSignature("{}", new Headers(), secret)).rejects.toThrow(/missing/);
    await expect(
      verifyStripeSignature("{}", new Headers({ "stripe-signature": "garbage" }), secret),
    ).rejects.toThrow(/malformed/);
    await expect(
      verifyStripeSignature("{}", new Headers({ "stripe-signature": "t=,v1=" }), secret),
    ).rejects.toThrow(/malformed/);
  });

  it("uses timing-safe compare (equal-length wrong sig still rejected)", async () => {
    const body = "{}";
    const ts = Math.floor(Date.now() / 1000);
    const good = createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex");
    const wrong = "f".repeat(good.length);
    const headers = new Headers({ "stripe-signature": `t=${ts},v1=${wrong}` });
    await expect(verifyStripeSignature(body, headers, secret)).rejects.toThrow(/mismatch/);
  });
});

describe("stripe · form encoding", () => {
  it("url-encodes keys and values, skips undefined/null", () => {
    const body = toFormBody({
      mode: "subscription",
      "line_items[0][price]": "price_123",
      quantity: 1,
      skipped: undefined,
      also_skipped: null,
      email: "a+b@example.com",
    });
    expect(body).toContain("mode=subscription");
    expect(body).toContain("line_items%5B0%5D%5Bprice%5D=price_123");
    expect(body).toContain("quantity=1");
    expect(body).toContain("email=a%2Bb%40example.com");
    expect(body).not.toContain("skipped");
    expect(body).not.toContain("also_skipped");
  });
});

describe("stripe · unixToIso", () => {
  it("converts Stripe unix seconds to ISO strings", () => {
    expect(unixToIso(1_700_000_000)).toBe(new Date(1_700_000_000_000).toISOString());
  });
  it("returns null for missing / invalid values", () => {
    expect(unixToIso(null)).toBeNull();
    expect(unixToIso(undefined)).toBeNull();
    expect(unixToIso(0)).toBeNull();
    expect(unixToIso(NaN)).toBeNull();
  });
});
