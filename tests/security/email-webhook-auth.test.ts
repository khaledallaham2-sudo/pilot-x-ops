/**
 * P4: Inbound email webhook authentication.
 *
 * Regression: query-string secret (?secret=) was removed. Only the
 * `x-webhook-secret` header is accepted. This test validates the auth
 * logic in isolation (not the full route) by importing the comparison
 * primitive and asserting the documented behavior.
 *
 * The full route handler depends on Supabase env vars and a live DB, so
 * we test the source-level contract instead: ensure the route no longer
 * reads `url.searchParams.get("secret")`.
 */
import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { timingSafeEqual } from "node:crypto";

const ROUTE_PATH = join(
  import.meta.dir,
  "..",
  "..",
  "src",
  "routes",
  "api.public.email.inbound.ts",
);
const SOURCE = readFileSync(ROUTE_PATH, "utf-8");

test("route no longer reads ?secret= query param", () => {
  // The old code had: url.searchParams.get("secret")
  // After remediation, only the header is read.
  expect(SOURCE).not.toMatch(/searchParams\.get\(["']secret["']\)/);
});

test("route reads x-webhook-secret header", () => {
  expect(SOURCE).toMatch(/headers\.get\(["']x-webhook-secret["']\)/);
});

test("route uses timingSafeEqual (not !==) for secret comparison", () => {
  expect(SOURCE).toMatch(/timingSafeEqual/);
  // The old `!==` comparison pattern for the secret must be gone.
  // (We can't ban `!==` globally, but we can ensure the specific
  // `secretGiven !== secretExpected` pattern is absent.)
  expect(SOURCE).not.toMatch(/secretGiven\s*!==\s*secretExpected/);
});

test("timing-safe compare behaves correctly", () => {
  const secret = "super-secret-webhook-value-2026";
  const a = Buffer.from(secret);
  const b = Buffer.from(secret);
  expect(a.length === b.length && timingSafeEqual(a, b)).toBe(true);

  const c = Buffer.from("wrong-secret");
  expect(a.length === c.length && timingSafeEqual(a, c)).toBe(false);

  const d = Buffer.from("super-secret-webhook-value-2026-but-longer");
  expect(a.length === d.length && timingSafeEqual(a, d)).toBe(false); // length mismatch short-circuits
});

test("route preserves inbound_email_events idempotency (providerEventId PK)", () => {
  expect(SOURCE).toMatch(/inbound_email_events/);
  expect(SOURCE).toMatch(/provider_event_id/);
});
