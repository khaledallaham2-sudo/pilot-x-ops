// Server-only helpers for the embeddable chat widget.
//
// Token architecture (post-remediation):
//   token = base64url(payload).base64url(HMAC-SHA256(payload, per-widget-secret))
//
// Each chat widget (channel_account of type=live_chat) has its own
// cryptographically random signing secret stored in widget_signing_secrets
// (server-only table, RLS-enabled, no client policies).
//
// Verification flow:
//   1. Decode the token payload WITHOUT verifying to read the channel_account id.
//   2. Load that widget's secret from the DB (service-role).
//   3. Verify the HMAC signature using the widget's own secret.
//   4. Check the visitor_session row exists, is not revoked, not expired,
//      and matches the token's {visitor, conversation, org, channel} claims.
//
// A secret for Widget A cannot forge tokens for Widget B because signing
// requires Widget B's secret, which is never exposed outside the server.
import { createHmac, timingSafeEqual, randomBytes } from "node:crypto";

export type WidgetToken = {
  v: string; // visitor id
  c: string; // conversation id
  o: string; // organization id
  a: string; // channel_account id
  exp: number; // seconds since epoch
};

export type VerifiedToken = WidgetToken & {
  sessionId: string; // visitor_sessions.id for this token
};

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64").replace(/=+$/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function b64urlDecode(s: string): Buffer {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/") + pad, "base64");
}

/**
 * Decode a token's payload WITHOUT verifying the signature.
 * Used to discover which widget's secret to use for verification.
 * Returns null if the token is structurally invalid.
 */
function decodePayloadUnverified(token: string): WidgetToken | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  try {
    return JSON.parse(b64urlDecode(parts[0]).toString("utf-8")) as WidgetToken;
  } catch {
    return null;
  }
}

/**
 * Verify an HMAC-SHA256 signature for `body` against `secret`.
 * Constant-time comparison via timingSafeEqual.
 */
function verifySig(body: string, sig: string, secret: string): boolean {
  const expected = createHmac("sha256", secret).update(body).digest();
  let actual: Buffer;
  try {
    actual = b64urlDecode(sig);
  } catch {
    return false;
  }
  if (expected.length !== actual.length) return false;
  return timingSafeEqual(expected, actual);
}

// ---- Per-widget secret resolution -------------------------------------

type WidgetSecretRow = { secret: string };

/**
 * Load the signing secret for a given channel_account from the DB.
 * Uses the service-role client; secrets are never exposed to clients.
 */
async function loadWidgetSecret(channelAccountId: string): Promise<string | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("widget_signing_secrets")
    .select("secret")
    .eq("channel_account_id", channelAccountId)
    .maybeSingle<WidgetSecretRow>();
  if (error || !data) return null;
  return data.secret;
}

/**
 * Ensure a widget has a signing secret; create one if missing (idempotent).
 * Called when a live_chat channel account is provisioned or on first use.
 */
export async function ensureWidgetSecret(channelAccountId: string, organizationId: string): Promise<string> {
  const existing = await loadWidgetSecret(channelAccountId);
  if (existing) return existing;
  const secret = b64url(createHmac("sha256", `${channelAccountId}:${Date.now()}:${Math.random()}`).digest()) + b64url(Buffer.from(cryptoRandomBytes(16)));
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // Best-effort insert; if a concurrent insert wins, re-read.
  const { error } = await supabaseAdmin.from("widget_signing_secrets").insert({
    channel_account_id: channelAccountId,
    organization_id: organizationId,
    secret,
  });
  if (error) {
    // Race: another request created it. Re-read.
    const retry = await loadWidgetSecret(channelAccountId);
    if (retry) return retry;
  }
  return secret;
}

/**
 * Rotate a widget's signing secret. All existing visitor sessions are
 * invalidated because tokens signed with the old secret will fail verification.
 * The old secret is retained in `rotated_from` for forensic reference only
 * (never used for verification after rotation).
 */
export async function rotateWidgetSecret(channelAccountId: string, organizationId: string): Promise<void> {
  const oldSecret = await loadWidgetSecret(channelAccountId);
  const newSecret = b64url(createHmac("sha256", `${channelAccountId}:rotate:${Date.now()}`).digest()) + b64url(Buffer.from(cryptoRandomBytes(16)));
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  await supabaseAdmin.from("widget_signing_secrets").upsert({
    channel_account_id: channelAccountId,
    organization_id: organizationId,
    secret: newSecret,
    rotated_at: new Date().toISOString(),
    rotated_from: oldSecret,
  });
  // Invalidate all active sessions for this widget's conversations.
  // (`.is("col", null)` has a supabase-js typing quirk; cast to any for this filter.)
  await (supabaseAdmin as any)
    .from("visitor_sessions")
    .update({ revoked_at: new Date().toISOString() })
    .eq("channel_account_id", channelAccountId)
    .is("revoked_at", null);
}

// ---- Token mint / verify ----------------------------------------------

export async function mintWidgetToken(
  payload: Omit<WidgetToken, "exp">,
  ttlSec = 60 * 60 * 24 * 30,
): Promise<string> {
  const secret = await loadWidgetSecret(payload.a);
  if (!secret) {
    throw new Error(`No signing secret for channel_account ${payload.a}`);
  }
  const p: WidgetToken = { ...payload, exp: Math.floor(Date.now() / 1000) + ttlSec };
  const body = b64url(JSON.stringify(p));
  const sig = b64url(createHmac("sha256", secret).update(body).digest());
  return `${body}.${sig}`;
}

/**
 * Verify a widget token end-to-end:
 *   1. Decode payload (unverified) to find the channel_account.
 *   2. Load that widget's secret.
 *   3. Verify signature.
 *   4. Check expiration.
 *   5. Check the visitor_session row exists, is not revoked/expired, and
 *      matches the token's claims.
 *
 * Returns the verified token (with sessionId) or null.
 */
export async function verifyWidgetToken(token: string | null | undefined): Promise<VerifiedToken | null> {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;

  // 1. Decode payload without verification to find the channel_account.
  const unverified = decodePayloadUnverified(token);
  if (!unverified || !unverified.a) return null;

  // 2. Load the widget's secret.
  const secret = await loadWidgetSecret(unverified.a);
  if (!secret) return null;

  // 3. Verify the signature with THIS widget's secret.
  if (!verifySig(body, sig, secret)) return null;

  // 4. Check expiration.
  if (!unverified.exp || unverified.exp * 1000 < Date.now()) return null;

  // 5. Check the visitor_sessions row.
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: session, error } = await supabaseAdmin
    .from("visitor_sessions")
    .select("id, visitor_id, conversation_id, organization_id, channel_account_id, token_hash, expires_at, revoked_at")
    .eq("visitor_id", unverified.v)
    .eq("conversation_id", unverified.c)
    .eq("channel_account_id", unverified.a)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !session) return null;
  if (session.revoked_at) return null; // explicitly revoked
  if (new Date(session.expires_at).getTime() < Date.now()) return null; // expired

  // All four bindings must match.
  if (
    session.organization_id !== unverified.o ||
    session.channel_account_id !== unverified.a ||
    session.visitor_id !== unverified.v ||
    session.conversation_id !== unverified.c
  ) {
    return null;
  }

  return { ...unverified, sessionId: session.id };
}

export function tokenHash(token: string): string {
  // NOTE: tokenHash uses WIDGET_HMAC_SECRET only as a legacy fallback for the
  // visitor_sessions.token_hash column. New tokens are signed with per-widget
  // secrets, but the session row's token_hash is still derived from the token
  // string for lookup/storage purposes. This does not affect token security
  // (verification uses the per-widget secret, not this hash).
  const s = process.env.WIDGET_HMAC_SECRET;
  if (!s) throw new Error("WIDGET_HMAC_SECRET not configured");
  return createHmac("sha256", s).update(token).digest("hex");
}

// ---- Origin / domain validation ---------------------------------------

/**
 * Extract the hostname of an Origin header for allow-list matching.
 * Returns null for missing/malformed origins.
 */
export function originHost(origin: string | null | undefined): string | null {
  if (!origin) return null;
  try {
    return new URL(origin).hostname.toLowerCase().replace(/\.+$/, "");
  } catch {
    return null;
  }
}

/**
 * Check whether a hostname matches an allow-list entry, with proper boundary
 * matching. `example.com` matches `example.com` and `*.example.com` (any
 * subdomain), but NOT `evil-example.com` or `fakeexample.com`.
 */
export function hostMatches(host: string, allowed: string): boolean {
  const h = host.toLowerCase().replace(/\.+$/, "");
  const a = allowed.toLowerCase().trim().replace(/\.+$/, "");
  if (!h || !a) return false;
  if (h === a) return true;
  // Subdomain match: host ends with ".allowed" (dot-prefixed prevents
  // evil-example.com from matching example.com).
  return h.endsWith(`.${a}`);
}

/**
 * Determine if a request origin is allowed to use a widget.
 *
 * FAIL-CLOSED: if allowed_domains is empty, the widget is locked to localhost
 * dev only (and only when WIDGET_ALLOW_LOCALHOST_DEV=1 is set). Production
 * widgets MUST configure allowed_domains explicitly.
 *
 * Lovable preview hosts (*.lovableapp.com / *.lovable.dev) are allowed as a
 * first-party exception so the customer's own Lovable-hosted site preview works.
 */
export function isOriginAllowed(
  origin: string | null | undefined,
  allowed: string[] | null | undefined,
): boolean {
  const host = originHost(origin);
  if (!host) return false;

  // First-party Lovable preview exception (the operator's own preview).
  if (isLovablePreviewHost(host)) return true;

  const list = (allowed ?? []).map((d) => d.trim()).filter(Boolean);
  if (list.length === 0) {
    // Fail-closed: only localhost in dev, and only if explicitly enabled.
    if (process.env.WIDGET_ALLOW_LOCALHOST_DEV === "1" && isLocalhost(host)) return true;
    return false;
  }
  return list.some((d) => hostMatches(host, d));
}

function isLocalhost(host: string): boolean {
  return host === "localhost" || host === "127.0.0.1" || host === "::1" || host.endsWith(".localhost");
}

function isLovablePreviewHost(host: string): boolean {
  return (
    host === "lovable.dev" ||
    host.endsWith(".lovable.dev") ||
    host === "lovableapp.com" ||
    host.endsWith(".lovableapp.com")
  );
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

// ---- timing-safe string compare (for shared secrets) ------------------

/** Constant-time comparison for two equal-length strings. */
export function timingSafeStringEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

// ---- tiny RNG helper (avoid importing node:crypto in too many places) --

function cryptoRandomBytes(n: number): Buffer {
  const { randomBytes } = require("node:crypto");
  return randomBytes(n);
}
