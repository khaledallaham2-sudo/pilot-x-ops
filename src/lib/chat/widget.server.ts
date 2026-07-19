// Server-only helpers for the embeddable chat widget.
// Token = base64url(payload).base64url(HMAC-SHA256(payload, secret))
import { createHmac, timingSafeEqual } from "node:crypto";

export type WidgetToken = {
  v: string; // visitor id
  c: string; // conversation id
  o: string; // organization id
  a: string; // channel_account id
  exp: number; // seconds since epoch
};

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64").replace(/=+$/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function b64urlDecode(s: string): Buffer {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/") + pad, "base64");
}

function secret(): string {
  const s = process.env.WIDGET_HMAC_SECRET;
  if (!s) throw new Error("WIDGET_HMAC_SECRET not configured");
  return s;
}

export function mintWidgetToken(payload: Omit<WidgetToken, "exp">, ttlSec = 60 * 60 * 24 * 30): string {
  const p: WidgetToken = { ...payload, exp: Math.floor(Date.now() / 1000) + ttlSec };
  const body = b64url(JSON.stringify(p));
  const sig = b64url(createHmac("sha256", secret()).update(body).digest());
  return `${body}.${sig}`;
}

export function verifyWidgetToken(token: string | null | undefined): WidgetToken | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = createHmac("sha256", secret()).update(body).digest();
  const actual = b64urlDecode(sig);
  if (expected.length !== actual.length) return null;
  if (!timingSafeEqual(expected, actual)) return null;
  try {
    const payload = JSON.parse(b64urlDecode(body).toString("utf-8")) as WidgetToken;
    if (payload.exp * 1000 < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export function tokenHash(token: string): string {
  return createHmac("sha256", secret()).update(token).digest("hex");
}

// Extract the hostname of an Origin header for allow-list matching.
export function originHost(origin: string | null | undefined): string | null {
  if (!origin) return null;
  try {
    return new URL(origin).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function isOriginAllowed(origin: string | null | undefined, allowed: string[] | null | undefined): boolean {
  const host = originHost(origin);
  if (!host) return false;
  const list = (allowed ?? []).map((d) => d.trim().toLowerCase()).filter(Boolean);
  if (list.length === 0) return true; // empty = allow-all (dev)
  return list.some((d) => host === d || host.endsWith(`.${d}`));
}

export const WIDGET_CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Widget-Token",
  "Access-Control-Max-Age": "86400",
  "Vary": "Origin",
} as const;

export function jsonCors(data: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: { "Content-Type": "application/json", ...WIDGET_CORS_HEADERS, ...(init.headers ?? {}) },
  });
}
