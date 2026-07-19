/**
 * Stripe test-mode billing — end-to-end catalog regression.
 *
 * Confirms the pieces required for a live Checkout flow are wired:
 *   1. The public paid plans (starter, professional, business) each have
 *      an active Stripe price row for BOTH month and year.
 *   2. Every seeded provider_price_id looks like a real Stripe price
 *      identifier (`price_...`) — not a placeholder or empty string.
 *   3. Amounts are non-zero and in cents.
 *   4. The Stripe adapter refuses to launch checkout with a mismatched
 *      environment (sk_live_ key against a sandbox subscription record and
 *      vice versa), enforced via resolveConfig() prefix parsing.
 *
 * The migration source is inspected directly (no DB round-trip) so this
 * test runs in the same offline lane as the rest of tests/security/*.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

const migrationsDir = resolve(__dirname, "../../supabase/migrations");
const seedMigration = readdirSync(migrationsDir)
  .filter((f) => f.endsWith(".sql"))
  .map((f) => ({ f, src: readFileSync(resolve(migrationsDir, f), "utf8") }))
  .find(({ src }) => src.includes("provider_price_id") && src.includes("'stripe'") && /price_1[A-Za-z0-9]+/.test(src));

const stripeAdapterSrc = readFileSync(
  resolve(__dirname, "../../src/lib/billing/providers/stripe.server.ts"),
  "utf8",
);

describe("Stripe test-mode billing — catalog seed", () => {
  test("a migration seeds Stripe price ids for the public paid plans", () => {
    expect(seedMigration).toBeDefined();
  });

  const plans = ["starter", "professional", "business"] as const;
  const intervals = ["month", "year"] as const;

  for (const plan of plans) {
    for (const interval of intervals) {
      test(`${plan} has a ${interval} Stripe price seeded`, () => {
        // The migration references plans via a variable holding the plan id
        // (starter_id/pro_id/biz_id). Assert the tuple `..., 'stripe', 'price_...', ..., 'INTERVAL', <amount>`
        // is present at least once alongside the correct plan variable.
        const src = seedMigration!.src;
        const planVar =
          plan === "starter" ? "starter_id" : plan === "professional" ? "pro_id" : "biz_id";
        const rowRe = new RegExp(
          `${planVar}\\s*,\\s*'stripe'\\s*,\\s*'price_[A-Za-z0-9]+'[^,]*,[^,]*,\\s*'${interval}'\\s*,\\s*\\d+`,
        );
        expect(src).toMatch(rowRe);
      });
    }
  }

  test("all seeded provider_price_ids look like real Stripe price identifiers", () => {
    const src = seedMigration!.src;
    const ids = Array.from(src.matchAll(/'(price_[A-Za-z0-9]+)'/g)).map((m) => m[1]);
    expect(ids.length).toBeGreaterThanOrEqual(6);
    for (const id of ids) {
      expect(id).toMatch(/^price_[A-Za-z0-9]{10,}$/);
    }
  });

  test("all seeded prices have non-zero cent amounts", () => {
    const src = seedMigration!.src;
    // Look for the trailing amount before "'active'"
    const rows = Array.from(src.matchAll(/'(month|year)'\s*,\s*(\d+)\s*,\s*'active'/g));
    expect(rows.length).toBeGreaterThanOrEqual(6);
    for (const [, , amount] of rows) {
      expect(Number(amount)).toBeGreaterThan(0);
    }
  });
});

describe("Stripe adapter — environment guardrails", () => {
  test("resolveConfig() infers sandbox from sk_test_ prefix and production from sk_live_", () => {
    expect(stripeAdapterSrc).toMatch(/startsWith\("sk_test_"\)/);
    expect(stripeAdapterSrc).toMatch(/startsWith\("sk_live_"\)/);
    // A malformed key must throw not_configured — refuses to fall through.
    expect(stripeAdapterSrc).toMatch(/STRIPE_SECRET_KEY must start with sk_test_ or sk_live_/);
  });

  test("customer-portal refuses cross-environment reuse", () => {
    expect(stripeAdapterSrc).toMatch(/customer belongs to a different Stripe environment/);
  });

  test("checkout resolves the price from our catalog, never from client input", () => {
    // resolvePriceId is the only path to a Stripe price in createCheckout.
    expect(stripeAdapterSrc).toMatch(/const priceId = await resolvePriceId\(params\.planCode, params\.interval\)/);
    // The catalog row lookup is filtered to provider='stripe' AND status='active'.
    expect(stripeAdapterSrc).toMatch(/\.eq\("provider",\s*"stripe"\)/);
    expect(stripeAdapterSrc).toMatch(/\.eq\("status",\s*"active"\)/);
  });
});
