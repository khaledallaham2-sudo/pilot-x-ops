// Phase 6 · Paddle Stage 1 unit tests — pure logic (status mapping,
// signature verification, subscription normalization). Provider I/O and
// DB-level concurrency triggers are covered separately.
import { describe, expect, it } from "bun:test";
import { createHmac } from "node:crypto";
import { __testing } from "@/lib/billing/providers/paddle.server";
import { BillingProviderError } from "@/lib/billing/providers/types";

const { mapStatus, normalizePaddleSubscription, verifyPaddleSignature } = __testing;

describe("paddle · status mapping", () => {
  it("maps current Paddle Billing statuses to internal vocabulary", () => {
    expect(mapStatus("active")).toBe("active");
    expect(mapStatus("trialing")).toBe("trialing");
    expect(mapStatus("past_due")).toBe("past_due");
    expect(mapStatus("paused")).toBe("paused");
    expect(mapStatus("canceled")).toBe("canceled");
  });
  it("falls back to incomplete for unknown provider status", () => {
    expect(mapStatus("weird_new_status")).toBe("incomplete");
    expect(mapStatus("")).toBe("incomplete");
  });
});

describe("paddle · normalizeSubscription", () => {
  it("extracts core fields and detects scheduled cancel", () => {
    const raw = {
      id: "sub_01",
      status: "active",
      customer_id: "ctm_01",
      current_billing_period: { starts_at: "2026-07-01T00:00:00Z", ends_at: "2026-08-01T00:00:00Z" },
      scheduled_change: { action: "cancel", effective_at: "2026-08-01T00:00:00Z" },
      items: [{ price: { id: "pri_01" } }],
    };
    const n = normalizePaddleSubscription(raw, "sandbox");
    expect(n.providerSubscriptionId).toBe("sub_01");
    expect(n.providerCustomerId).toBe("ctm_01");
    expect(n.providerPriceId).toBe("pri_01");
    expect(n.status).toBe("active");
    expect(n.cancelAtPeriodEnd).toBe(true);
    expect(n.environment).toBe("sandbox");
    expect(n.rawStatus).toBe("active");
  });
  it("rejects malformed payloads", () => {
    expect(() => normalizePaddleSubscription({}, "sandbox")).toThrow(BillingProviderError);
    expect(() => normalizePaddleSubscription(null, "sandbox")).toThrow(BillingProviderError);
  });
});

describe("paddle · webhook signature", () => {
  const secret = "whsec_test_" + "a".repeat(32);
  function sign(body: string, ts: number): string {
    const h1 = createHmac("sha256", secret).update(`${ts}:${body}`).digest("hex");
    return `ts=${ts};h1=${h1}`;
  }

  it("accepts a valid signature", async () => {
    const body = JSON.stringify({ event_id: "evt_1", event_type: "subscription.updated", occurred_at: "2026-07-19T00:00:00Z" });
    const ts = Math.floor(Date.now() / 1000);
    const headers = new Headers({ "paddle-signature": sign(body, ts) });
    await expect(verifyPaddleSignature(body, headers, secret)).resolves.toBeUndefined();
  });

  it("rejects a tampered body", async () => {
    const body = JSON.stringify({ event_id: "evt_1", event_type: "subscription.updated" });
    const ts = Math.floor(Date.now() / 1000);
    const headers = new Headers({ "paddle-signature": sign(body, ts) });
    await expect(verifyPaddleSignature(body + "x", headers, secret)).rejects.toThrow(BillingProviderError);
  });

  it("rejects a stale timestamp (>5min)", async () => {
    const body = "{}";
    const ts = Math.floor(Date.now() / 1000) - 600;
    const headers = new Headers({ "paddle-signature": sign(body, ts) });
    await expect(verifyPaddleSignature(body, headers, secret)).rejects.toThrow(/timestamp/);
  });

  it("rejects a wrong secret", async () => {
    const body = "{}";
    const ts = Math.floor(Date.now() / 1000);
    const headers = new Headers({ "paddle-signature": sign(body, ts) });
    await expect(verifyPaddleSignature(body, headers, "different-secret")).rejects.toThrow(/mismatch/);
  });

  it("rejects a missing / malformed header", async () => {
    await expect(verifyPaddleSignature("{}", new Headers(), secret)).rejects.toThrow(/missing/);
    await expect(
      verifyPaddleSignature("{}", new Headers({ "paddle-signature": "garbage" }), secret),
    ).rejects.toThrow(/malformed/);
  });
});
