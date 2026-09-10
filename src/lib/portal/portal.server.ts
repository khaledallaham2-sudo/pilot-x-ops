// Server-only. Portal token, session, cookie, rate-limit, and email helpers.
// Never import this module at top-level of a client-reachable file.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

// -------- Tokens ------------------------------------------------------------

/** 32-byte urlsafe base64 token (~43 chars). */
export function mintToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Constant-time token comparison via hash. */
export function tokensMatch(candidate: string, storedHash: string): boolean {
  const a = Buffer.from(hashToken(candidate), "hex");
  const b = Buffer.from(storedHash, "hex");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

// -------- Cookies -----------------------------------------------------------

export const PORTAL_COOKIE = "opsp_portal";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30d
const MAGIC_LINK_TTL_SECONDS = 15 * 60; // 15 min

export function sessionMaxAgeSeconds() { return SESSION_TTL_SECONDS; }
export function magicLinkTtlSeconds() { return MAGIC_LINK_TTL_SECONDS; }

export function buildSessionCookie(token: string): string {
  return [
    `${PORTAL_COOKIE}=${token}`,
    "Path=/",
    "HttpOnly",
    "Secure",
    "SameSite=Lax",
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ].join("; ");
}

export function buildClearCookie(): string {
  return `${PORTAL_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export function readPortalCookie(request: Request): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const raw of header.split(";")) {
    const [k, ...rest] = raw.trim().split("=");
    if (k === PORTAL_COOKIE) return rest.join("=");
  }
  return null;
}

// -------- IP hash (privacy-preserving) --------------------------------------

export function hashIp(ip: string | null): string | null {
  if (!ip) return null;
  return createHash("sha256").update(ip).digest("hex").slice(0, 32);
}

export function clientIp(request: Request): string | null {
  // Cloudflare overwrites this header; the leftmost X-Forwarded-For is client-controlled.
  return request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
}

// -------- Session resolution ------------------------------------------------

export type PortalSessionContext = {
  sessionRowId: string;
  organizationId: string;
  customerId: string;
  expiresAt: string;
};

/**
 * Resolve the currently authenticated portal session for a specific organization.
 * Returns null when the cookie is missing/invalid/expired or belongs to a
 * different organization. Never trusts the caller-supplied organizationId as
 * authorization authority — it only constrains the lookup.
 */
export async function resolvePortalSession(
  request: Request,
  organizationId: string
): Promise<PortalSessionContext | null> {
  const token = readPortalCookie(request);
  if (!token || token.length < 30) return null;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("portal_sessions")
    .select("id, organization_id, customer_id, expires_at, consumed_at, purpose")
    .eq("token_hash", hashToken(token))
    .eq("purpose", "session")
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (error || !data) return null;
  if (data.consumed_at) return null; // revoked / logged out
  if (new Date(data.expires_at).getTime() <= Date.now()) return null;
  // Touch last_used_at (best effort, don't block).
  await supabaseAdmin
    .from("portal_sessions")
    .update({ last_used_at: new Date().toISOString() } as never)
    .eq("id", data.id);
  return {
    sessionRowId: data.id,
    organizationId: data.organization_id,
    customerId: data.customer_id,
    expiresAt: data.expires_at,
  };
}

// -------- Rate limiting -----------------------------------------------------

export type RateBucket =
  | "magic_link_request"
  | "magic_link_verify"
  | "ai_ask"
  | "reply"
  | "support_request"
  | "portal_visit";

export async function consumeRate(
  orgId: string | null,
  bucketKey: string,
  kind: RateBucket,
  windowSeconds: number,
  max: number
): Promise<{ allowed: boolean; count: number }> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.rpc("portal_rate_limit_consume", {
      _org: orgId,
      _bucket_key: bucketKey,
      _kind: kind,
      _window_seconds: windowSeconds,
    } as never);
    if (error || typeof data !== "number" || !Number.isSafeInteger(data) || data < 1) {
      return { allowed: false, count: 0 };
    }
    const count = data;
    return { allowed: count <= max, count };
  } catch {
    return { allowed: false, count: 0 };
  }
}

// -------- Magic-link email --------------------------------------------------

const RESEND_URL = "https://connector-gateway.lovable.dev/resend/emails";

/**
 * Send a portal magic-link email. Never logs the token.
 * Returns { sent: true } on success; { sent: false, reason } otherwise.
 * Callers must always return a generic response to the browser regardless of
 * this outcome to avoid customer-existence leaks.
 */
export async function sendMagicLinkEmail(opts: {
  toEmail: string;
  portalName: string;
  brandColor?: string | null;
  supportEmail?: string | null;
  verifyUrl: string; // absolute URL containing the raw token
  expiresInMinutes: number;
  orgId: string;
}): Promise<{ sent: boolean; reason?: string }> {
  const LOVABLE_API_KEY = process.env.LOVABLE_API_KEY;
  const RESEND_API_KEY = process.env.RESEND_API_KEY;
  if (!LOVABLE_API_KEY || !RESEND_API_KEY) {
    // eslint-disable-next-line no-console
    console.warn("[portal] Email provider not configured; magic link not sent");
    return { sent: false, reason: "email_not_configured" };
  }

  // Look up the org's first active email channel for a valid From.
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: channel } = await supabaseAdmin
    .from("email_channel_settings")
    .select("support_address, reply_from_name")
    .eq("organization_id", opts.orgId)
    .limit(1)
    .maybeSingle();

  const fromAddr = channel?.support_address ?? opts.supportEmail;
  if (!fromAddr) {
    return { sent: false, reason: "no_verified_sender" };
  }
  const fromLine = channel?.reply_from_name
    ? `${channel.reply_from_name} <${fromAddr}>`
    : `${opts.portalName} <${fromAddr}>`;

  const brand = opts.brandColor || "#6366F1";
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#f6f7fb;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px">
    <tr><td align="center">
      <table role="presentation" width="520" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:14px;overflow:hidden;box-shadow:0 4px 12px rgba(15,23,42,0.06)">
        <tr><td style="padding:28px 32px 8px 32px">
          <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#64748b">${escapeHtml(opts.portalName)}</div>
          <h1 style="margin:8px 0 0 0;font-size:22px;line-height:1.3;color:#0f172a">Your secure sign-in link</h1>
        </td></tr>
        <tr><td style="padding:16px 32px 8px 32px;font-size:14px;line-height:1.6;color:#334155">
          Click the button below to sign in to your support account. This link expires in ${opts.expiresInMinutes} minutes and can only be used once.
        </td></tr>
        <tr><td style="padding:20px 32px" align="left">
          <a href="${escapeAttr(opts.verifyUrl)}"
             style="display:inline-block;background:${brand};color:#ffffff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:10px;font-size:14px">
            Sign in securely
          </a>
        </td></tr>
        <tr><td style="padding:0 32px 20px 32px;font-size:12px;color:#64748b;line-height:1.6">
          If you did not request this email, you can safely ignore it — no account changes have been made.
        </td></tr>
        <tr><td style="padding:16px 32px 28px 32px;border-top:1px solid #e2e8f0;font-size:11px;color:#94a3b8">
          Sent by ${escapeHtml(opts.portalName)} · Powered by OpsPilot
        </td></tr>
      </table>
    </td></tr>
  </table></body></html>`;

  const text = `Sign in to ${opts.portalName}\n\nOpen this link to sign in (expires in ${opts.expiresInMinutes} minutes, single use):\n${opts.verifyUrl}\n\nIf you did not request this email, you can ignore it.`;

  try {
    const res = await fetch(RESEND_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${LOVABLE_API_KEY}`,
        "X-Connection-Api-Key": RESEND_API_KEY,
      },
      body: JSON.stringify({
        from: fromLine,
        to: [opts.toEmail],
        subject: `Your ${opts.portalName} sign-in link`,
        text,
        html,
      }),
    });
    if (!res.ok) {
      // eslint-disable-next-line no-console
      console.warn("[portal] magic link email failed:", res.status);
      return { sent: false, reason: `provider_${res.status}` };
    }
    return { sent: true };
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn("[portal] magic link email error:", e instanceof Error ? e.message : String(e));
    return { sent: false, reason: "provider_error" };
  }
}

function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function escapeAttr(s: string) { return escapeHtml(s); }

// -------- Standard JSON response helpers ------------------------------------

export function json(data: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...(init.headers || {}) },
  });
}

export function jsonWithCookie(data: unknown, cookie: string, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json");
  headers.set("Cache-Control", "no-store");
  headers.append("Set-Cookie", cookie);
  return new Response(JSON.stringify(data), { ...init, headers });
}

// -------- Customer-safe message filter --------------------------------------

/**
 * The single reusable rule for whether a message row is customer-visible.
 * Called consistently by every customer-facing surface (portal, widget, future
 * APIs). Do not duplicate this logic elsewhere.
 */
export function isMessageCustomerVisible(m: { kind: string | null; is_internal: boolean | null }): boolean {
  if (m.is_internal) return false;
  return m.kind === "customer" || m.kind === "agent" || m.kind === "ai";
}
