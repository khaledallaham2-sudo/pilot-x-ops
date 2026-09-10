// Best-effort out-of-band notifications for AI escalations.
// Never throws — failures are logged and swallowed.
import { validateWebhookUrl } from "@/lib/webhooks/url-guard.server";

type EscalationPayload = {
  orgId: string;
  conversationId: string;
  reason: string;
  detail?: string | null;
  preview?: string | null;
};

const RESEND_URL = "https://connector-gateway.lovable.dev/resend/emails";

function siteUrl(): string {
  return process.env.PUBLIC_SITE_URL || "https://pilot-x-ops.lovable.app";
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
}

export async function notifyEscalation(p: EscalationPayload): Promise<void> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: settings } = await supabaseAdmin
      .from("org_notification_settings")
      .select("notification_email, slack_webhook_url, notify_on_escalation")
      .eq("organization_id", p.orgId)
      .maybeSingle();

    if (!settings || !settings.notify_on_escalation) return;

    const link = `${siteUrl()}/app/inbox?c=${p.conversationId}`;
    const subject = `New AI escalation — ${p.reason}`;
    const preview = (p.preview ?? p.detail ?? "").toString().slice(0, 300);

    // Fire in parallel, catch each independently.
    await Promise.all([
      settings.slack_webhook_url ? sendSlack(settings.slack_webhook_url, { subject, reason: p.reason, preview, link }) : null,
      settings.notification_email ? sendEmail(settings.notification_email, { subject, reason: p.reason, preview, link }) : null,
    ].filter(Boolean) as Promise<unknown>[]);
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn("[notifications] escalation notify failed", (e as Error)?.message);
  }
}

async function sendSlack(webhookUrl: string, m: { subject: string; reason: string; preview: string; link: string }) {
  try {
    // Settings can be written through the database API, bypassing the UI.
    const url = new URL(validateWebhookUrl(webhookUrl));
    if (url.hostname !== "hooks.slack.com" || url.port || !url.pathname.startsWith("/services/")) return;
    const body = {
      text: `${m.subject}\n${m.preview}\n${m.link}`,
      blocks: [
        { type: "header", text: { type: "plain_text", text: "🚨 AI escalation" } },
        { type: "section", fields: [
          { type: "mrkdwn", text: `*Reason:*\n${m.reason}` },
        ] },
        m.preview ? { type: "section", text: { type: "mrkdwn", text: `>${m.preview.replace(/\n/g, "\n>")}` } } : null,
        { type: "actions", elements: [
          { type: "button", text: { type: "plain_text", text: "Open in Inbox" }, url: m.link, style: "primary" },
        ] },
      ].filter(Boolean),
    };
    const res = await fetch(url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      // eslint-disable-next-line no-console
      console.warn("[notifications] slack webhook non-2xx", res.status);
    }
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn("[notifications] slack error", (e as Error)?.message);
  }
}

async function sendEmail(to: string, m: { subject: string; reason: string; preview: string; link: string }) {
  try {
    const LOVABLE_API_KEY = process.env.LOVABLE_API_KEY;
    const RESEND_API_KEY = process.env.RESEND_API_KEY;
    if (!LOVABLE_API_KEY || !RESEND_API_KEY) return;

    const html = `<!doctype html><html><body style="margin:0;padding:0;background:#f6f7fb;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#0f172a">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
    <table role="presentation" width="520" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 4px 12px rgba(15,23,42,.06)">
      <tr><td style="padding:24px 28px 8px">
        <div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#64748b">OpsPilot</div>
        <h1 style="margin:6px 0 0;font-size:20px;line-height:1.3">🚨 AI escalated a conversation</h1>
      </td></tr>
      <tr><td style="padding:8px 28px;font-size:14px;line-height:1.6;color:#334155">
        <p style="margin:8px 0"><strong>Reason:</strong> ${esc(m.reason)}</p>
        ${m.preview ? `<p style="margin:8px 0;padding:12px;background:#f1f5f9;border-radius:8px;font-size:13px">${esc(m.preview)}</p>` : ""}
      </td></tr>
      <tr><td style="padding:8px 28px 24px" align="left">
        <a href="${esc(m.link)}" style="display:inline-block;background:#6366F1;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600;font-size:14px">Open in Inbox</a>
      </td></tr>
    </table>
  </td></tr></table></body></html>`;

    const res = await fetch(RESEND_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "Authorization": `Bearer ${LOVABLE_API_KEY}`,
        "X-Connection-Api-Key": RESEND_API_KEY,
      },
      body: JSON.stringify({
        from: "OpsPilot Alerts <alerts@resend.dev>",
        to: [to],
        subject: m.subject,
        html,
      }),
    });
    if (!res.ok) {
      // eslint-disable-next-line no-console
      console.warn("[notifications] email non-2xx", res.status, await res.text().catch(() => ""));
    }
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn("[notifications] email error", (e as Error)?.message);
  }
}
