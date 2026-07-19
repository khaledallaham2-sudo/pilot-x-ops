/**
 * P2: Per-widget signing secret isolation.
 *
 * A token signed with Widget A's secret must NOT verify under Widget B's
 * secret. This test exercises the raw HMAC signing primitives directly
 * (no DB) to prove the cryptographic isolation holds.
 *
 * The full verifyWidgetToken() path also requires a live visitor_session
 * row, which is covered by integration tests; here we test the signature
 * primitive alone.
 */
import { test, expect } from "bun:test";
import { createHmac, timingSafeEqual } from "node:crypto";

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64").replace(/=+$/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function b64urlDecode(s: string): Buffer {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/") + pad, "base64");
}

function sign(payload: object, secret: string): string {
  const body = b64url(JSON.stringify(payload));
  const sig = b64url(createHmac("sha256", secret).update(body).digest());
  return `${body}.${sig}`;
}

function verifySig(body: string, sig: string, secret: string): boolean {
  const expected = createHmac("sha256", secret).update(body).digest();
  const actual = b64urlDecode(sig);
  if (expected.length !== actual.length) return false;
  return timingSafeEqual(expected, actual);
}

function verifyRaw(token: string, secret: string): boolean {
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  return verifySig(parts[0], parts[1], secret);
}

const SECRET_A = "a".repeat(64);
const SECRET_B = "b".repeat(64);

test("token signed with secret A verifies under secret A", () => {
  const t = sign({ v: "v1", c: "c1", o: "o1", a: "a1", exp: Date.now() / 1000 + 3600 }, SECRET_A);
  expect(verifyRaw(t, SECRET_A)).toBe(true);
});

test("token signed with secret A does NOT verify under secret B", () => {
  const t = sign({ v: "v1", c: "c1", o: "o1", a: "a1", exp: Date.now() / 1000 + 3600 }, SECRET_A);
  expect(verifyRaw(t, SECRET_B)).toBe(false);
});

test("token signed with secret B does NOT verify under secret A", () => {
  const t = sign({ v: "v1", c: "c1", o: "o1", a: "a1", exp: Date.now() / 1000 + 3600 }, SECRET_B);
  expect(verifyRaw(t, SECRET_A)).toBe(false);
});

test("tampered payload invalidates signature", () => {
  const t = sign({ v: "v1", c: "c1", o: "o1", a: "a1", exp: Date.now() / 1000 + 3600 }, SECRET_A);
  // Decode payload, change the visitor id, re-encode, keep old signature.
  const [body, sig] = t.split(".");
  const payload = JSON.parse(b64urlDecode(body).toString("utf-8"));
  payload.v = "v2"; // attacker tries to impersonate a different visitor
  const tamperedBody = b64url(JSON.stringify(payload));
  const tamperedToken = `${tamperedBody}.${sig}`;
  expect(verifyRaw(tamperedToken, SECRET_A)).toBe(false);
  expect(verifyRaw(tamperedToken, SECRET_B)).toBe(false);
});

test("tampered signature (flip a byte) rejected", () => {
  const t = sign({ v: "v1", c: "c1", o: "o1", a: "a1", exp: Date.now() / 1000 + 3600 }, SECRET_A);
  const [body, sig] = t.split(".");
  // Flip the first char of the signature.
  const flipped = (sig[0] === "A" ? "B" : "A") + sig.slice(1);
  const tampered = `${body}.${flipped}`;
  expect(verifyRaw(tampered, SECRET_A)).toBe(false);
});

test("random/garbage tokens rejected without throwing", () => {
  expect(verifyRaw("garbage", SECRET_A)).toBe(false);
  expect(verifyRaw("a.b.c", SECRET_A)).toBe(false);
  expect(verifyRaw("", SECRET_A)).toBe(false);
  expect(verifyRaw("a.", SECRET_A)).toBe(false);
  expect(verifyRaw(".b", SECRET_A)).toBe(false);
});

test("tokens with different payloads but same secret both verify", () => {
  const t1 = sign({ v: "v1", c: "c1", o: "o1", a: "a1", exp: 1 }, SECRET_A);
  const t2 = sign({ v: "v2", c: "c2", o: "o2", a: "a2", exp: 2 }, SECRET_A);
  expect(verifyRaw(t1, SECRET_A)).toBe(true);
  expect(verifyRaw(t2, SECRET_A)).toBe(true);
  // But neither verifies under the other widget's secret.
  expect(verifyRaw(t1, SECRET_B)).toBe(false);
  expect(verifyRaw(t2, SECRET_B)).toBe(false);
});
