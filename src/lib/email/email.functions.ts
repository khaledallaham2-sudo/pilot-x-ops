// Client-safe module. Handler bodies run server-side.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const RESEND_URL = "https://connector-gateway.lovable.dev/resend/emails";

function makeMessageId(orgId: string, domain: string) {
  const rand = crypto.randomUUID().replace(/-/g, "");
  return `<${rand}.${orgId.slice(0, 8)}@${domain}>`;
}

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function textToHtml(text: string, signatureHtml?: string | null): string {
  const escaped = text
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/\n/g, "<br/>");
  const body = `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5;color:#0f172a">${escaped}</div>`;
  if (signatureHtml) return `${body}<br/><br/>${signatureHtml}`;
  return body;
}

// ---- Send email reply -------------------------------------------------------

export const sendEmailReply = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { conversationId: string; body: string; isInternal?: boolean }) => d)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { conversationId, body, isInternal } = data;

    // Load conversation + channel context
    const { data: conv, error: convErr } = await supabase
      .from("conversations")
      .select(
        "id, organization_id, channel, subject, external_thread_id, channel_account_id, customer_id, customers(email, full_name)"
      )
      .eq("id", conversationId)
      .maybeSingle();
    if (convErr || !conv) throw new Error("Conversation not found");

    const orgId = conv.organization_id as string;

    // Internal notes: never send email
    if (isInternal) {
      const { error } = await supabase.from("messages").insert({
        conversation_id: conversationId,
        organization_id: orgId,
        kind: "note" as const,
        author_user_id: userId,
        body: body.trim(),
        is_internal: true,
        delivery_status: "sent" as const,
      } as never);
      if (error) throw new Error(error.message);
      return { ok: true, channel: "note" as const };
    }

    // Non-email channels: plain agent message
    if (conv.channel !== "email") {
      const { data: msg, error } = await supabase
        .from("messages")
        .insert({
          conversation_id: conversationId,
          organization_id: orgId,
          kind: "agent" as const,
          author_user_id: userId,
          body: body.trim(),
          is_internal: false,
          delivery_status: "sent" as const,
          sent_at: new Date().toISOString(),
        } as never)
        .select("id")
        .maybeSingle();
      if (error) throw new Error(error.message);
      return { ok: true, channel: conv.channel as string, messageId: msg?.id };
    }

    // Email channel: needs channel_account + settings + customer email
    if (!conv.channel_account_id) throw new Error("Conversation has no email channel account");
    const customerEmail = (conv.customers as { email?: string } | null)?.email;
    if (!customerEmail) throw new Error("Customer has no email address on file");

    const { data: settings, error: sErr } = await supabase
      .from("email_channel_settings")
      .select("support_address, reply_from_name, signature_html, signature_text, sending_domain, domain_verified")
      .eq("channel_account_id", conv.channel_account_id)
      .maybeSingle();
    if (sErr || !settings) throw new Error("Email channel not configured");

    // Load latest inbound message id for In-Reply-To/References threading
    const { data: lastInbound } = await supabase
      .from("messages")
      .select("provider_message_id")
      .eq("conversation_id", conversationId)
      .eq("kind", "customer")
      .not("provider_message_id", "is", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const domain = settings.sending_domain?.trim() || settings.support_address.split("@")[1] || "opspilot.local";
    const providerMessageId = makeMessageId(orgId, domain);
    const inReplyTo = lastInbound?.provider_message_id ?? conv.external_thread_id ?? null;

    const fromName = settings.reply_from_name?.trim() || "Support";
    const fromLine = `${fromName} <${settings.support_address}>`;
    const subject = conv.subject
      ? conv.subject.startsWith("Re:") ? conv.subject : `Re: ${conv.subject}`
      : "Re: your message";

    // Insert pending message first so it appears in the UI immediately.
    const { data: msg, error: insErr } = await supabase
      .from("messages")
      .insert({
        conversation_id: conversationId,
        organization_id: orgId,
        kind: "agent" as const,
        author_user_id: userId,
        body: body.trim(),
        html_body: textToHtml(body.trim(), settings.signature_html),
        subject,
        from_address: settings.support_address,
        to_addresses: [customerEmail],
        in_reply_to: inReplyTo,
        provider_message_id: providerMessageId,
        is_internal: false,
        delivery_status: "queued" as const,
      } as never)
      .select("id")
      .maybeSingle();
    if (insErr || !msg) throw new Error(insErr?.message ?? "Failed to record message");

    // Build outbound payload
    const headers: Record<string, string> = { "Message-Id": providerMessageId };
    if (inReplyTo) {
      headers["In-Reply-To"] = inReplyTo;
      headers["References"] = inReplyTo;
    }

    const LOVABLE_API_KEY = process.env.LOVABLE_API_KEY;
    const RESEND_API_KEY = process.env.RESEND_API_KEY;

    if (!LOVABLE_API_KEY || !RESEND_API_KEY) {
      // Mark as failed but keep message so user can retry once configured.
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      await supabaseAdmin
        .from("messages")
        .update({ delivery_status: "failed" as const, error_detail: "Email provider not configured" } as never)
        .eq("id", msg.id);
      throw new Error("Email provider not configured");
    }

    let providerId: string | null = null;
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
          to: [customerEmail],
          subject,
          text: body.trim() + (settings.signature_text ? `\n\n${settings.signature_text}` : ""),
          html: textToHtml(body.trim(), settings.signature_html),
          headers,
        }),
      });
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Resend ${res.status}: ${errText.slice(0, 300)}`);
      }
      const json = (await res.json()) as { id?: string };
      providerId = json.id ?? null;
    } catch (e: unknown) {
      const err = e instanceof Error ? e.message : String(e);
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      await supabaseAdmin
        .from("messages")
        .update({ delivery_status: "failed" as const, error_detail: err } as never)
        .eq("id", msg.id);
      throw new Error(err);
    }

    // Mark sent
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin
      .from("messages")
      .update({
        delivery_status: "sent" as const,
        sent_at: new Date().toISOString(),
        // Keep the header Message-Id: customers reply to it, and inbound
        // threading matches provider_message_id against In-Reply-To/References.
        // Resend's returned id is its internal send id, not the header value.
        provider_message_id: providerMessageId,
      } as never)
      .eq("id", msg.id);

    return { ok: true, channel: "email" as const, messageId: msg.id, providerId };
  });

// ---- Retry a failed outbound email -----------------------------------------
//
// Previously this deleted the failed message and returned {ok:true} without
// re-sending — losing support history and pretending success. The new behavior:
//   1. Load the failed message and its conversation context.
//   2. Guard: only messages with delivery_status='failed' can be retried
//      (prevents duplicate sends of already-delivered messages).
//   3. Re-issue a new provider Message-Id and POST to Resend.
//   4. On success: update the SAME row to delivery_status='sent' with the new
//      provider_message_id (history preserved, no duplicate row).
//   5. On failure: keep the row at delivery_status='failed' with updated error.
// Idempotency: the provider_message_id is renewed on each retry so Resend
// treats it as a fresh send. A successfully-delivered message cannot be retried.

export const retryEmailMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { messageId: string }) => d)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: msg, error } = await supabase
      .from("messages")
      .select("id, conversation_id, organization_id, body, kind, delivery_status, to_addresses, subject, in_reply_to")
      .eq("id", data.messageId)
      .maybeSingle();
    if (error || !msg) throw new Error("Message not found");

    // Guard: only failed outbound messages can be retried.
    if (msg.delivery_status !== "failed") {
      throw new Error(`Only failed messages can be retried (current: ${msg.delivery_status})`);
    }
    if (msg.kind !== "agent") {
      throw new Error("Only outbound agent messages can be retried");
    }

    // Verify membership (the assertMember call needs org from the message row).
    const { data: conv } = await supabase
      .from("conversations")
      .select("id, organization_id, channel, subject, external_thread_id, channel_account_id, customers(email, full_name)")
      .eq("id", msg.conversation_id)
      .maybeSingle();
    if (!conv) throw new Error("Conversation not found");
    // assertMember throws on non-membership
    const role = await (async () => {
      const { data: m } = await supabase
        .from("organization_members")
        .select("role, status")
        .eq("organization_id", conv.organization_id)
        .eq("user_id", userId)
        .eq("status", "active")
        .maybeSingle();
      if (!m) throw new Error("Not a member of organization");
      return m.role as string;
    })();
    void role;

    const orgId = conv.organization_id as string;

    // Non-email channels: just flip status back to sent (no provider call).
    if (conv.channel !== "email") {
      await supabase.from("messages").update({
        delivery_status: "sent",
        error_detail: null,
        sent_at: new Date().toISOString(),
      }).eq("id", msg.id);
      return { ok: true, messageId: msg.id, channel: conv.channel };
    }

    // Email channel: need settings + recipient.
    if (!conv.channel_account_id) throw new Error("Conversation has no email channel account");
    const recipient = msg.to_addresses?.[0]
      ?? (conv.customers as { email?: string } | null)?.email
      ?? null;
    if (!recipient) throw new Error("No recipient address on file");

    const { data: settings, error: sErr } = await supabase
      .from("email_channel_settings")
      .select("support_address, reply_from_name, signature_html, signature_text, sending_domain, domain_verified")
      .eq("channel_account_id", conv.channel_account_id)
      .maybeSingle();
    if (sErr || !settings) throw new Error("Email channel not configured");

    const domain = settings.sending_domain?.trim() || settings.support_address.split("@")[1] || "opspilot.local";
    const providerMessageId = makeMessageId(orgId, domain);
    const inReplyTo = msg.in_reply_to ?? conv.external_thread_id ?? null;
    const fromName = settings.reply_from_name?.trim() || "Support";
    const fromLine = `${fromName} <${settings.support_address}>`;
    const subject = msg.subject
      ? (msg.subject.startsWith("Re:") ? msg.subject : `Re: ${msg.subject}`)
      : (conv.subject ? (conv.subject.startsWith("Re:") ? conv.subject : `Re: ${conv.subject}`) : "Re: your message");

    const headers: Record<string, string> = { "Message-Id": providerMessageId };
    if (inReplyTo) {
      headers["In-Reply-To"] = inReplyTo;
      headers["References"] = inReplyTo;
    }

    const LOVABLE_API_KEY = process.env.LOVABLE_API_KEY;
    const RESEND_API_KEY = process.env.RESEND_API_KEY;
    if (!LOVABLE_API_KEY || !RESEND_API_KEY) {
      throw new Error("Email provider not configured");
    }

    // Mark as queued (optimistic) before sending.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.from("messages").update({
      delivery_status: "queued",
      error_detail: null,
      provider_message_id: providerMessageId,
    }).eq("id", msg.id);

    let providerId: string | null = null;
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
          to: [recipient],
          subject,
          text: msg.body + (settings.signature_text ? `\n\n${settings.signature_text}` : ""),
          html: textToHtml(msg.body, settings.signature_html),
          headers,
        }),
      });
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Resend ${res.status}: ${errText.slice(0, 300)}`);
      }
      const json = (await res.json()) as { id?: string };
      providerId = json.id ?? null;
    } catch (e: unknown) {
      const err = e instanceof Error ? e.message : String(e);
      await supabaseAdmin.from("messages").update({
        delivery_status: "failed",
        error_detail: err,
      }).eq("id", msg.id);
      throw new Error(err);
    }

    // Success: update the SAME row (history preserved, no duplicate).
    await supabaseAdmin.from("messages").update({
      delivery_status: "sent",
      sent_at: new Date().toISOString(),
      // Keep the header Message-Id (see sendEmailReply): Resend's returned id
      // is its internal send id and would break inbound threading.
      provider_message_id: providerMessageId,
      error_detail: null,
    }).eq("id", msg.id);

    return { ok: true, messageId: msg.id, channel: "email", providerId };
  });

// ---- Inbound utility: parse addresses --------------------------------------

export { stripHtml };
