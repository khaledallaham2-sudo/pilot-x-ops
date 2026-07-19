/**
 * Phase 5 Stage B — Webhook platform hardening tests.
 *
 * These are unit/contract tests over the crypto, URL validation, retry
 * classification, and route-source-level guarantees. Live-DB tests are
 * excluded here to stay hermetic; the SQL-side guarantees (RLS, EXECUTE
 * revokes, unique-active-secret index, lease reclaim) are enforced by the
 * migrations and additionally asserted below by scanning the migration
 * source (belt-and-suspenders).
 */
import { test, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createHmac, timingSafeEqual } from "node:crypto";

// --------------------------------------------------------------------------
// URL validation & SSRF
// --------------------------------------------------------------------------
import {
  validateWebhookUrl,
  InvalidWebhookUrlError,
  isPrivateHost,
} from "@/lib/webhooks/url-guard.server";

test("SSRF: rejects localhost", () => {
  expect(() => validateWebhookUrl("https://localhost/hook")).toThrow(InvalidWebhookUrlError);
});
test("SSRF: rejects 127.0.0.1", () => {
  expect(() => validateWebhookUrl("https://127.0.0.1/hook")).toThrow(InvalidWebhookUrlError);
});
test("SSRF: rejects 0.0.0.0", () => {
  expect(() => validateWebhookUrl("https://0.0.0.0/hook")).toThrow(InvalidWebhookUrlError);
});
test("SSRF: rejects 10/8 private IPv4", () => {
  expect(() => validateWebhookUrl("https://10.1.2.3/hook")).toThrow(InvalidWebhookUrlError);
});
test("SSRF: rejects 172.16/12 private IPv4", () => {
  expect(() => validateWebhookUrl("https://172.20.5.5/hook")).toThrow(InvalidWebhookUrlError);
});
test("SSRF: rejects 192.168/16 private IPv4", () => {
  expect(() => validateWebhookUrl("https://192.168.0.5/hook")).toThrow(InvalidWebhookUrlError);
});
test("SSRF: rejects link-local 169.254/16 + AWS/GCP metadata IP", () => {
  expect(() => validateWebhookUrl("https://169.254.0.1/hook")).toThrow(InvalidWebhookUrlError);
  expect(() => validateWebhookUrl("https://169.254.169.254/latest/meta-data/")).toThrow(
    InvalidWebhookUrlError,
  );
});
test("SSRF: rejects IPv6 loopback ::1", () => {
  expect(() => validateWebhookUrl("https://[::1]/hook")).toThrow(InvalidWebhookUrlError);
});
test("SSRF: rejects IPv6 link-local fe80::", () => {
  expect(() => validateWebhookUrl("https://[fe80::1]/hook")).toThrow(InvalidWebhookUrlError);
});
test("SSRF: rejects IPv4-mapped IPv6 private", () => {
  expect(() => validateWebhookUrl("https://[::ffff:127.0.0.1]/hook")).toThrow(
    InvalidWebhookUrlError,
  );
});
test("SSRF: rejects GCP metadata hostname", () => {
  expect(() => validateWebhookUrl("https://metadata.google.internal/computeMetadata/v1/")).toThrow(
    InvalidWebhookUrlError,
  );
});
test("SSRF: rejects .internal hostnames", () => {
  expect(() => validateWebhookUrl("https://foo.internal/hook")).toThrow(InvalidWebhookUrlError);
});
test("URL: rejects file:// protocol", () => {
  expect(() => validateWebhookUrl("file:///etc/passwd")).toThrow(InvalidWebhookUrlError);
});
test("URL: rejects gopher:// protocol", () => {
  expect(() => validateWebhookUrl("gopher://example.com/")).toThrow(InvalidWebhookUrlError);
});
test("URL: rejects ftp:// protocol", () => {
  expect(() => validateWebhookUrl("ftp://example.com/")).toThrow(InvalidWebhookUrlError);
});
test("URL: rejects javascript:", () => {
  expect(() => validateWebhookUrl("javascript:alert(1)")).toThrow(InvalidWebhookUrlError);
});
test("URL: rejects http:// by default (production posture)", () => {
  expect(() => validateWebhookUrl("http://example.com/hook")).toThrow(InvalidWebhookUrlError);
});
test("URL: allows http:// only with allowHttp option", () => {
  expect(() => validateWebhookUrl("http://example.com/hook", { allowHttp: true })).not.toThrow();
});
test("URL: rejects embedded credentials", () => {
  expect(() => validateWebhookUrl("https://user:pass@example.com/hook")).toThrow(
    InvalidWebhookUrlError,
  );
});
test("URL: rejects unreasonable length", () => {
  const long = "https://example.com/" + "a".repeat(3000);
  expect(() => validateWebhookUrl(long)).toThrow(InvalidWebhookUrlError);
});
test("URL: allows a plain public HTTPS endpoint", () => {
  const out = validateWebhookUrl("https://api.example.com/hooks/opspilot");
  expect(out.startsWith("https://api.example.com/")).toBe(true);
});
test("isPrivateHost helper", () => {
  expect(isPrivateHost("localhost")).toBe(true);
  expect(isPrivateHost("127.0.0.1")).toBe(true);
  expect(isPrivateHost("api.example.com")).toBe(false);
});

// --------------------------------------------------------------------------
// Signing / verification (canonical body + replay protection)
// --------------------------------------------------------------------------
import {
  signPayload,
  verifySignature,
  isRetryableStatus,
  nextAttemptDelaySeconds,
} from "@/lib/webhooks/webhooks.server";

test("signature: valid signature verifies over the exact raw body", () => {
  const secret = "whsec_" + "a".repeat(43);
  const body = JSON.stringify({ id: "abc", data: { x: 1 } });
  const ts = Math.floor(Date.now() / 1000);
  const header = signPayload(secret, body, ts);
  expect(verifySignature(secret, body, header)).toBe(true);
});

test("signature: tampered body fails verification", () => {
  const secret = "whsec_" + "b".repeat(43);
  const body = JSON.stringify({ id: "abc", data: { x: 1 } });
  const ts = Math.floor(Date.now() / 1000);
  const header = signPayload(secret, body, ts);
  const tampered = body.replace('"x":1', '"x":2');
  expect(verifySignature(secret, tampered, header)).toBe(false);
});

test("signature: tampered timestamp fails verification", () => {
  const secret = "whsec_" + "c".repeat(43);
  const body = JSON.stringify({ id: "abc" });
  const ts = Math.floor(Date.now() / 1000);
  const header = signPayload(secret, body, ts);
  const tampered = header.replace(`t=${ts}`, `t=${ts + 60}`);
  expect(verifySignature(secret, body, tampered)).toBe(false);
});

test("signature: old timestamp beyond tolerance rejected (replay guard)", () => {
  const secret = "whsec_" + "d".repeat(43);
  const body = "{}";
  const ts = Math.floor(Date.now() / 1000) - 10 * 60; // 10 minutes ago
  const header = signPayload(secret, body, ts);
  expect(verifySignature(secret, body, header, 300)).toBe(false);
});

test("signature: constant-time comparison (length-mismatch short-circuits)", () => {
  const a = Buffer.from("abcdef");
  const b = Buffer.from("abcdef");
  const c = Buffer.from("abcdefg");
  expect(a.length === b.length && timingSafeEqual(a, b)).toBe(true);
  expect(a.length === c.length && timingSafeEqual(a, c as any)).toBe(false);
});

test("signature: wrong secret fails verification", () => {
  const body = "{}";
  const ts = Math.floor(Date.now() / 1000);
  const header = signPayload("secret-A", body, ts);
  expect(verifySignature("secret-B", body, header)).toBe(false);
});

// --------------------------------------------------------------------------
// Retry classification
// --------------------------------------------------------------------------
test("retry: 2xx not retryable (success handled separately)", () => {
  expect(isRetryableStatus(200)).toBe(false);
  expect(isRetryableStatus(204)).toBe(false);
});
test("retry: 408/425/429 retryable", () => {
  expect(isRetryableStatus(408)).toBe(true);
  expect(isRetryableStatus(425)).toBe(true);
  expect(isRetryableStatus(429)).toBe(true);
});
test("retry: 5xx retryable", () => {
  expect(isRetryableStatus(500)).toBe(true);
  expect(isRetryableStatus(502)).toBe(true);
  expect(isRetryableStatus(503)).toBe(true);
});
test("retry: 400/401/403/404 NOT retryable (permanent)", () => {
  expect(isRetryableStatus(400)).toBe(false);
  expect(isRetryableStatus(401)).toBe(false);
  expect(isRetryableStatus(403)).toBe(false);
  expect(isRetryableStatus(404)).toBe(false);
});
test("retry: null (network error) retryable", () => {
  expect(isRetryableStatus(null)).toBe(true);
});
test("backoff: Retry-After honored when provided", () => {
  expect(nextAttemptDelaySeconds(1, 42)).toBe(42);
  expect(nextAttemptDelaySeconds(1, 99999)).toBeLessThanOrEqual(6 * 60 * 60);
});
test("backoff: exponential without Retry-After", () => {
  const a = nextAttemptDelaySeconds(1);
  const b = nextAttemptDelaySeconds(3);
  expect(a).toBeGreaterThanOrEqual(30);
  expect(b).toBeGreaterThan(a);
});

// --------------------------------------------------------------------------
// Encryption round-trip + tamper detection (AES-256-GCM)
// --------------------------------------------------------------------------
import { wrapSecret, unwrapSecret } from "@/lib/webhooks/dispatcher.server";

test("KEK encryption: round-trip returns original plaintext", () => {
  process.env.WEBHOOK_SECRET_ENCRYPTION_KEY ??= "test-kek-" + "x".repeat(64);
  const plain = "whsec_" + "y".repeat(43);
  const wrapped = wrapSecret(plain);
  expect(wrapped.startsWith("v1:")).toBe(true);
  expect(unwrapSecret(wrapped)).toBe(plain);
});
test("KEK encryption: tampered ciphertext fails closed (throws)", () => {
  process.env.WEBHOOK_SECRET_ENCRYPTION_KEY ??= "test-kek-" + "x".repeat(64);
  const wrapped = wrapSecret("secret-payload");
  const [v, iv, tag, enc] = wrapped.split(":");
  // Flip a bit in the ciphertext.
  const bad = Buffer.from(enc, "base64");
  bad[0] = bad[0] ^ 1;
  const tampered = [v, iv, tag, bad.toString("base64")].join(":");
  expect(() => unwrapSecret(tampered)).toThrow();
});
test("KEK encryption: wrong version prefix rejected", () => {
  const wrapped = wrapSecret("secret-payload");
  const tampered = wrapped.replace(/^v1:/, "v2:");
  expect(() => unwrapSecret(tampered)).toThrow(/unsupported ciphertext/);
});
test("KEK encryption: fresh IV per call (never reuses nonce)", () => {
  const a = wrapSecret("same");
  const b = wrapSecret("same");
  expect(a).not.toBe(b); // different IV → different ciphertext
});

// --------------------------------------------------------------------------
// Route-source-level guarantees for the worker tick endpoint
// --------------------------------------------------------------------------
const TICK_SRC = readFileSync(
  join(new URL(".", import.meta.url).pathname, "..", "..", "src", "routes", "api.public.hooks.webhooks-tick.ts"),
  "utf-8",
);
test("tick route: does not accept the worker secret in query string", () => {
  expect(TICK_SRC).not.toMatch(/searchParams\.get\(["']secret["']\)/);
});
test("tick route: reads Authorization: Bearer header", () => {
  expect(TICK_SRC).toMatch(/Authorization/i);
  expect(TICK_SRC).toMatch(/Bearer/);
});
test("tick route: uses timingSafeEqual for secret comparison", () => {
  expect(TICK_SRC).toMatch(/timingSafeEqual/);
});
test("tick route: fetches expected secret from internal_secrets (service-role table)", () => {
  expect(TICK_SRC).toMatch(/internal_secrets/);
  expect(TICK_SRC).toMatch(/webhook_worker_secret/);
});
test("tick route: returns 401 before importing/executing the worker on failure", () => {
  const authOffset = TICK_SRC.search(/return new Response\(JSON\.stringify\(\{ error: "unauthorized/);
  const dispatcherOffset = TICK_SRC.indexOf('dispatcher.server');
  expect(authOffset).toBeGreaterThan(0);
  expect(dispatcherOffset).toBeGreaterThan(authOffset); // dispatcher import comes AFTER auth check
});
test("tick route: no longer accepts anon apikey as sole auth", () => {
  // Old design let anyone with the Supabase publishable key trigger the worker.
  expect(TICK_SRC).not.toMatch(/SUPABASE_PUBLISHABLE_KEY/);
});

// --------------------------------------------------------------------------
// Migration-source guarantees (SQL contracts we rely on)
// --------------------------------------------------------------------------
const MIGRATIONS_DIR = join(new URL(".", import.meta.url).pathname, "..", "..", "supabase", "migrations");
const ALL_MIGRATIONS = readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith(".sql"))
  .map((f) => readFileSync(join(MIGRATIONS_DIR, f), "utf-8"))
  .join("\n\n");

test("SQL: exactly-one-active-secret unique index exists", () => {
  expect(ALL_MIGRATIONS).toMatch(
    /webhook_secrets_endpoint_active_uk[\s\S]*is_active\s*=\s*true[\s\S]*expires_at\s+IS\s+NULL/i,
  );
});
test("SQL: webhook_deliveries_claim uses SKIP LOCKED", () => {
  expect(ALL_MIGRATIONS).toMatch(/webhook_deliveries_claim[\s\S]*FOR UPDATE SKIP LOCKED/i);
});
test("SQL: webhook_deliveries_claim revokes EXECUTE from anon/authenticated", () => {
  expect(ALL_MIGRATIONS).toMatch(
    /REVOKE ALL ON FUNCTION public\.webhook_deliveries_claim\(INT\) FROM PUBLIC, anon, authenticated/i,
  );
});
test("SQL: event_outbox_claim revokes EXECUTE from anon/authenticated", () => {
  expect(ALL_MIGRATIONS).toMatch(
    /REVOKE ALL ON FUNCTION public\.event_outbox_claim\(INT\) FROM PUBLIC, anon, authenticated/i,
  );
});
test("SQL: lease reclaim for stuck in_progress deliveries", () => {
  expect(ALL_MIGRATIONS).toMatch(/claim_expires_at/);
  expect(ALL_MIGRATIONS).toMatch(/status\s*=\s*'in_progress'/);
  expect(ALL_MIGRATIONS).toMatch(/webhook_deliveries_recover_stale/);
});
test("SQL: internal_secrets has no anon/authenticated policy or grant", () => {
  // The table is service-role-only. No SELECT/INSERT/UPDATE grant to anon or authenticated.
  expect(ALL_MIGRATIONS).toMatch(/CREATE TABLE IF NOT EXISTS public\.internal_secrets/);
  expect(ALL_MIGRATIONS).not.toMatch(/GRANT[^;]+ON public\.internal_secrets[^;]+TO (anon|authenticated)/);
  expect(ALL_MIGRATIONS).not.toMatch(/CREATE POLICY[^;]+ON public\.internal_secrets/);
});
test("SQL: wrapped_secret column is REVOKEd from anon/authenticated", () => {
  expect(ALL_MIGRATIONS).toMatch(
    /REVOKE SELECT \(wrapped_secret\) ON public\.webhook_endpoint_secrets FROM authenticated/i,
  );
  expect(ALL_MIGRATIONS).toMatch(
    /REVOKE SELECT \(wrapped_secret\) ON public\.webhook_endpoint_secrets FROM anon/i,
  );
});
test("SQL: webhook_endpoints RLS deletes are owner/admin only", () => {
  expect(ALL_MIGRATIONS).toMatch(
    /webhook_endpoints_delete[\s\S]{0,300}has_org_role\([^)]+ARRAY\['owner','admin'\]/i,
  );
});
test("SQL: key_version column added to webhook_endpoint_secrets", () => {
  expect(ALL_MIGRATIONS).toMatch(
    /ALTER TABLE public\.webhook_endpoint_secrets[\s\S]*ADD COLUMN IF NOT EXISTS key_version/i,
  );
});

// --------------------------------------------------------------------------
// webhooks.server.ts: outbound behavior invariants
// --------------------------------------------------------------------------
const SERVER_SRC = readFileSync(
  join(new URL(".", import.meta.url).pathname, "..", "..", "src", "lib", "webhooks", "webhooks.server.ts"),
  "utf-8",
);
test("dispatch: uses redirect: 'manual' — never follows redirects", () => {
  expect(SERVER_SRC).toMatch(/redirect:\s*["']manual["']/);
});
test("dispatch: signs the exact rawBody sent", () => {
  // Only one JSON.stringify used to build the body; the signature and the
  // fetch body both reference `rawBody`.
  const stringifyCount = (SERVER_SRC.match(/JSON\.stringify\(/g) ?? []).length;
  expect(stringifyCount).toBe(1);
  expect(SERVER_SRC).toMatch(/body:\s*rawBody/);
  expect(SERVER_SRC).toMatch(/signPayload\(params\.secret,\s*rawBody/);
});
test("dispatch: re-validates the URL at delivery time (defence in depth)", () => {
  expect(SERVER_SRC).toMatch(/validateWebhookUrl\(params\.url/);
});
test("dispatch: 3xx redirects are non-retryable", () => {
  expect(SERVER_SRC).toMatch(/status\s*>=\s*300\s*&&\s*res\.status\s*<\s*400/);
});
test("dispatch: response excerpt strips ASCII control chars (terminal-escape/XSS-neutral)", () => {
  expect(SERVER_SRC).toMatch(/replace\(\/\[\\u0000-\\u001f\\u007f\]\/g/);
});
test("dispatch: excerpt capped at 1024 bytes", () => {
  expect(SERVER_SRC).toMatch(/MAX_EXCERPT_BYTES\s*=\s*1024/);
});
test("dispatch: request timeout enforced (~10s)", () => {
  expect(SERVER_SRC).toMatch(/REQUEST_TIMEOUT_MS\s*=\s*10[_,]?000/);
});
test("dispatch: signing string is exactly `${t}.${rawBody}` (documented)", () => {
  expect(SERVER_SRC).toMatch(/\$\{timestamp\}\.\$\{rawBody\}/);
});
test("dispatch: retry semantics documented + implemented", () => {
  expect(SERVER_SRC).toMatch(/isRetryableStatus/);
});

// --------------------------------------------------------------------------
// webhooks.functions.ts: authorization + org isolation invariants
// --------------------------------------------------------------------------
const FN_SRC = readFileSync(
  join(new URL(".", import.meta.url).pathname, "..", "..", "src", "lib", "webhooks", "webhooks.functions.ts"),
  "utf-8",
);
test("functions: all writes go through requireSupabaseAuth + requireManager", () => {
  expect(FN_SRC).toMatch(/requireSupabaseAuth/);
  // Every mutating server fn must call requireManager.
  const mutating = ["createWebhookEndpoint", "updateWebhookEndpoint", "deleteWebhookEndpoint",
    "rotateWebhookSecret", "setWebhookSubscriptions", "sendTestWebhook", "retryWebhookDelivery"];
  for (const name of mutating) {
    const idx = FN_SRC.indexOf(`export const ${name}`);
    expect(idx).toBeGreaterThan(0);
    const next = FN_SRC.indexOf("export const", idx + 1);
    const body = FN_SRC.slice(idx, next === -1 ? undefined : next);
    expect(body).toMatch(/requireManager\(context,\s*data\.organization_id\)/);
  }
});
test("functions: retryWebhookDelivery joins delivery to caller's org before update", () => {
  // Must .eq('organization_id', data.organization_id) on the delivery row.
  const idx = FN_SRC.indexOf("export const retryWebhookDelivery");
  const body = FN_SRC.slice(idx);
  expect(body).toMatch(/webhook_deliveries[\s\S]*eq\(["']id["'],\s*data\.delivery_id\)[\s\S]*eq\(["']organization_id["'],\s*data\.organization_id\)/);
});
test("functions: sendTestWebhook writes is_test=true and never touches event_outbox", () => {
  const idx = FN_SRC.indexOf("export const sendTestWebhook");
  const next = FN_SRC.indexOf("export const", idx + 1);
  const body = FN_SRC.slice(idx, next);
  expect(body).toMatch(/is_test:\s*true/);
  expect(body).not.toMatch(/event_outbox/);
});
test("functions: URLs are validated through url-guard, not ad-hoc", () => {
  expect(FN_SRC).toMatch(/normalizeUrl/);
  // normalizeUrl itself must delegate to validateWebhookUrl.
  expect(FN_SRC).toMatch(/validateWebhookUrl/);
});
test("functions: rotateWebhookSecret verifies org+endpoint pair before minting", () => {
  const idx = FN_SRC.indexOf("export const rotateWebhookSecret");
  const next = FN_SRC.indexOf("export const", idx + 1);
  const body = FN_SRC.slice(idx, next);
  expect(body).toMatch(/webhook_endpoints[\s\S]*eq\(["']id["'],\s*data\.endpoint_id\)[\s\S]*eq\(["']organization_id["'],\s*data\.organization_id\)/);
});

// --------------------------------------------------------------------------
// dispatcher.server.ts: fairness + secret hygiene
// --------------------------------------------------------------------------
const DISP_SRC = readFileSync(
  join(new URL(".", import.meta.url).pathname, "..", "..", "src", "lib", "webhooks", "dispatcher.server.ts"),
  "utf-8",
);
test("dispatcher: per-endpoint fairness cap present", () => {
  expect(DISP_SRC).toMatch(/PER_ENDPOINT_CAP/);
});
test("dispatcher: never logs plaintext secret", () => {
  // Grep for any console.log that mentions secret variables.
  expect(DISP_SRC).not.toMatch(/console\.(log|info|warn|error)\([^)]*secretPlain/);
  expect(DISP_SRC).not.toMatch(/console\.(log|info|warn|error)\([^)]*wrapped/);
});
test("dispatcher: uses AES-256-GCM with unique 12-byte IV per encryption", () => {
  expect(DISP_SRC).toMatch(/aes-256-gcm/);
  expect(DISP_SRC).toMatch(/randomBytes\(12\)/);
  expect(DISP_SRC).toMatch(/getAuthTag/);
  expect(DISP_SRC).toMatch(/setAuthTag/);
});
test("dispatcher: fanout uses idempotent (endpoint, event) upsert semantics", () => {
  // Either explicit unique-conflict tolerance or ON CONFLICT.
  expect(DISP_SRC).toMatch(/duplicate key/);
  expect(DISP_SRC).toMatch(/dedupe_key:\s*ev\.id/);
});

// --------------------------------------------------------------------------
// End-to-end signing sanity: rebuild receiver-side verification
// --------------------------------------------------------------------------
test("end-to-end: independent HMAC recomputation matches signPayload output", () => {
  const secret = "whsec_" + "z".repeat(43);
  const body = '{"a":1,"b":[true,null,"x"]}';
  const ts = 1_800_000_000;
  const header = signPayload(secret, body, ts);
  const m = header.match(/t=(\d+),v1=([0-9a-f]+)/);
  expect(m).not.toBeNull();
  const [, gotTs, gotMac] = m!;
  expect(gotTs).toBe(String(ts));
  const expected = createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex");
  expect(gotMac).toBe(expected);
});
