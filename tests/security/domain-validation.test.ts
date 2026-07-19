/**
 * P3: Origin / allowed_domains validation.
 * Fail-closed on empty allow-list; safe boundary matching.
 */
import { test, expect, beforeEach } from "bun:test";

// The module reads process.env.WIDGET_ALLOW_LOCALHOST_DEV, so reset it between tests.
const ENV_KEY = "WIDGET_ALLOW_LOCALHOST_DEV";

// Import after env setup. Bun resolves ESM once; we re-import per env by
// clearing the require cache.
async function importFresh() {
  const mod = await import(`../../src/lib/chat/widget.server.ts?t=${Date.now()}`);
  return mod;
}

beforeEach(() => {
  delete process.env[ENV_KEY];
});

test("empty allowed_domains rejects external origins (fail-closed)", async () => {
  const { isOriginAllowed } = await importFresh();
  expect(isOriginAllowed("https://evil.com", [])).toBe(false);
  expect(isOriginAllowed("https://example.com", null)).toBe(false);
  expect(isOriginAllowed(undefined, [])).toBe(false);
});

test("empty allowed_domains rejects in production even for normal hosts", async () => {
  const { isOriginAllowed } = await importFresh();
  expect(isOriginAllowed("https://myapp.vercel.app", [])).toBe(false);
});

test("localhost allowed only when WIDGET_ALLOW_LOCALHOST_DEV=1", async () => {
  const { isOriginAllowed } = await importFresh();
  expect(isOriginAllowed("http://localhost:3000", [])).toBe(false);
  process.env[ENV_KEY] = "1";
  const mod2 = await importFresh();
  expect(mod2.isOriginAllowed("http://localhost:3000", [])).toBe(true);
  expect(mod2.isOriginAllowed("http://127.0.0.1:5173", [])).toBe(true);
});

test("exact host match allowed", async () => {
  const { isOriginAllowed } = await importFresh();
  expect(isOriginAllowed("https://example.com", ["example.com"])).toBe(true);
});

test("subdomain match allowed", async () => {
  const { isOriginAllowed } = await importFresh();
  expect(isOriginAllowed("https://www.example.com", ["example.com"])).toBe(true);
  expect(isOriginAllowed("https://support.example.com", ["example.com"])).toBe(true);
  expect(isOriginAllowed("https://a.b.c.example.com", ["example.com"])).toBe(true);
});

test("lookalike hosts are REJECTED (boundary matching)", async () => {
  const { isOriginAllowed } = await importFresh();
  // The critical regression: must NOT allow evil-example.com when only example.com is allowed.
  expect(isOriginAllowed("https://evil-example.com", ["example.com"])).toBe(false);
  expect(isOriginAllowed("https://fakeexample.com", ["example.com"])).toBe(false);
  expect(isOriginAllowed("https://example.co", ["example.com"])).toBe(false);
  expect(isOriginAllowed("https://example.com.evil.com", ["example.com"])).toBe(false);
  expect(isOriginAllowed("https://notexample.com", ["example.com"])).toBe(false);
});

test("port differences are handled at host level (port stripped by URL parser)", async () => {
  const { isOriginAllowed } = await importFresh();
  // originHost extracts hostname only, so port doesn't factor into match.
  // This means example.com:8443 matches example.com — acceptable for widget embedding
  // (the security boundary is the domain, not the port).
  expect(isOriginAllowed("https://example.com:8443", ["example.com"])).toBe(true);
});

test("trailing dots normalized", async () => {
  const { isOriginAllowed } = await importFresh();
  expect(isOriginAllowed("https://example.com.", ["example.com"])).toBe(true);
  expect(isOriginAllowed("https://example.com", ["example.com."])).toBe(true);
});

test("missing Origin rejected", async () => {
  const { isOriginAllowed } = await importFresh();
  expect(isOriginAllowed(null, ["example.com"])).toBe(false);
  expect(isOriginAllowed("", ["example.com"])).toBe(false);
});

test("malformed Origin rejected", async () => {
  const { isOriginAllowed } = await importFresh();
  expect(isOriginAllowed("not-a-url", ["example.com"])).toBe(false);
  expect(isOriginAllowed("://", ["example.com"])).toBe(false);
});

test("Lovable preview hosts always allowed (first-party exception)", async () => {
  const { isOriginAllowed } = await importFresh();
  expect(isOriginAllowed("https://myapp.lovable.app", [])).toBe(false); // lovable.app not in allowlist
  expect(isOriginAllowed("https://myapp.lovableapp.com", [])).toBe(true);
  expect(isOriginAllowed("https://myapp.lovable.dev", [])).toBe(true);
  expect(isOriginAllowed("https://lovable.dev", [])).toBe(true);
});

test("multiple allowed domains", async () => {
  const { isOriginAllowed } = await importFresh();
  expect(isOriginAllowed("https://a.com", ["a.com", "b.com"])).toBe(true);
  expect(isOriginAllowed("https://b.com", ["a.com", "b.com"])).toBe(true);
  expect(isOriginAllowed("https://c.com", ["a.com", "b.com"])).toBe(false);
});

test("whitespace and case normalized in allowed_domains", async () => {
  const { isOriginAllowed } = await importFresh();
  expect(isOriginAllowed("https://EXAMPLE.com", ["  example.com  "])).toBe(true);
  expect(isOriginAllowed("https://Example.Com", ["EXAMPLE.COM"])).toBe(true);
});

test("empty string entries in allowed_domains ignored", async () => {
  const { isOriginAllowed } = await importFresh();
  expect(isOriginAllowed("https://evil.com", ["", "  ", "example.com"])).toBe(false);
  expect(isOriginAllowed("https://example.com", ["", "  "])).toBe(false);
});
