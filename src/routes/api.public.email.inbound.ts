import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import sanitizeHtml from "sanitize-html";
import { timingSafeEqual } from "node:crypto";

// Provider-agnostic inbound email webhook.
// Auth: shared-secret via `x-webhook-secret` header ONLY.
// (Query-string secrets were removed — they leak into proxy/CDN/analytics logs.)
// Timing-safe comparison prevents secret discovery via response-time analysis.
// Payload (JSON): { messageId, inReplyTo?, references?, from, to, cc?, subject?, text?, html?, providerEventId? }
// Provider webhooks (e.g. Resend Inbound) can be wired to POST here after a
// domain is verified. For now this endpoint is the shared entry point for all
// inbound email; a per-provider adapter can normalize its payload before POSTing.
//
// REMAINING LIMITATION: this is a shared-secret fallback, not a cryptographic
// signature. If/when Resend publishes a signed-webhook contract, replace this
// with signature verification. Replay protection is provided by the
// inbound_email_events PK on provider_event_id (idempotency).

const InboundSchema = z.object({
  providerEventId: z.string().min(1).max(300).optional(),
  provider: z.string().max(50).optional().default("resend"),
  messageId: z.string().min(1).max(500),
  inReplyTo: z.string().max(500).optional().nullable(),
  references: z.array(z.string().max(500)).optional(),
  from: z.string().email().max(320),
  fromName: z.string().max(200).optional().nullable(),
  to: z.union([z.string().email().max(320), z.array(z.string().email().max(320))]),
  cc: z.array(z.string().email().max(320)).optional(),
  subject: z.string().max(998).optional().nullable(),
  text: z.string().max(500_000).optional().nullable(),
  html: z.string().max(1_000_000).optional().nullable(),
  headers: z.record(z.string(), z.string()).optional(),
});

const SANITIZE_OPTS: sanitizeHtml.IOptions = {
  allowedTags: [
    "p", "br", "strong", "em", "u", "s", "a", "ul", "ol", "li",
    "blockquote", "pre", "code", "h1", "h2", "h3", "h4", "hr", "img",
  ],
  allowedAttributes: {
    a: ["href", "title", "rel", "target"],
    img: ["src", "alt"],
  },
  allowedSchemes: ["http", "https", "mailto", "cid"],
  transformTags: {
    a: sanitizeHtml.simpleTransform("a", { rel: "noopener noreferrer", target: "_blank" }),
  },
};

function htmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, "\n\n").trim();
}

// Strip quoted history (common patterns) so only the new reply becomes the body.
function stripQuoted(text: string): string {
  const markers = [
    /^On .+ wrote:$/im,
    /^-{2,} ?Original Message ?-{2,}/im,
    /^From:.+$/im,
    /^Le .+ écrit\s?:$/im,
  ];
  let cut = text.length;
  for (const re of markers) {
    const m = text.match(re);
    if (m && m.index !== undefined && m.index < cut) cut = m.index;
  }
  const cleaned = text.slice(0, cut).trim();
  return cleaned || text.trim();
}

export const Route = createFileRoute("/api/public/email/inbound")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secretExpected = process.env.INBOUND_EMAIL_WEBHOOK_SECRET;
        if (!secretExpected) {
          return new Response("Inbound not configured", { status: 503 });
        }
        // Header-only auth. Query-string secrets removed (they leak in logs).
        const secretGiven = request.headers.get("x-webhook-secret") ?? "";
        // Timing-safe comparison. Mismatched length returns false up front
        // (timingSafeEqual requires equal length); otherwise constant-time.
        const a = Buffer.from(secretGiven);
        const b = Buffer.from(secretExpected);
        const ok =
          a.length === b.length &&
          a.length > 0 &&
          timingSafeEqual(a, b);
        if (!ok) {
          return new Response("Unauthorized", { status: 401 });
        }

        let payload: unknown;
        try {
          payload = await request.json();
        } catch {
          return new Response("Invalid JSON", { status: 400 });
        }
        const parsed = InboundSchema.safeParse(payload);
        if (!parsed.success) {
          return Response.json({ error: "Invalid payload", detail: parsed.error.flatten() }, { status: 400 });
        }
        const evt = parsed.data;

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

        // Idempotency: insert the event row FIRST. The PK on
        // inbound_email_events.provider_event_id is the dedupe gate — a
        // unique violation means a concurrent/duplicate delivery already
        // claimed this event, so we stop before any other writes.
        const eventId = evt.providerEventId ?? evt.messageId;
        const { error: evtInsErr } = await supabaseAdmin
          .from("inbound_email_events")
          .insert({
            provider_event_id: eventId,
            provider: evt.provider,
            received_at: new Date().toISOString(),
            raw_headers: evt.headers ?? null,
          } as never);
        if (evtInsErr) {
          // 23505 = unique_violation → already processed (or in flight).
          if (String(evtInsErr.code ?? "") === "23505") {
            return Response.json({ ok: true, deduped: true });
          }
          return Response.json({ error: evtInsErr.message }, { status: 500 });
        }

        // Resolve destination channel: first `to` address that matches a configured support_address.
        const toList = Array.isArray(evt.to) ? evt.to : [evt.to];
        let channelAccountId: string | null = null;
        let organizationId: string | null = null;
        for (const addr of toList) {
          const { data: match } = await supabaseAdmin.rpc("resolve_email_channel", { _address: addr });
          if (Array.isArray(match) && match.length > 0) {
            channelAccountId = match[0].channel_account_id;
            organizationId = match[0].organization_id;
            break;
          }
        }
        if (!channelAccountId || !organizationId) {
          // Event row already recorded by the idempotency gate above;
          // nothing to process for an unknown recipient.
          return Response.json({ ok: false, reason: "unknown_recipient" }, { status: 202 });
        }

        // Upsert customer by email within org.
        let customerId: string | null = null;
        {
          const { data: existingCust } = await supabaseAdmin
            .from("customers")
            .select("id")
            .eq("organization_id", organizationId)
            .eq("email", evt.from)
            .maybeSingle();
          if (existingCust) {
            customerId = existingCust.id;
          } else {
            const { data: newCust, error: cErr } = await supabaseAdmin
              .from("customers")
              .insert({
                organization_id: organizationId,
                email: evt.from,
                full_name: evt.fromName?.trim() || evt.from.split("@")[0],
              } as never)
              .select("id")
              .maybeSingle();
            if (cErr) return Response.json({ error: cErr.message }, { status: 500 });
            customerId = newCust?.id ?? null;
          }
        }

        // Thread: match by inReplyTo/references → existing message → its conversation.
        let conversationId: string | null = null;
        const threadCandidates = [
          ...(evt.inReplyTo ? [evt.inReplyTo] : []),
          ...(evt.references ?? []),
        ];
        if (threadCandidates.length > 0) {
          const { data: threadMsg } = await supabaseAdmin
            .from("messages")
            .select("conversation_id")
            .eq("organization_id", organizationId)
            .in("provider_message_id", threadCandidates)
            .limit(1)
            .maybeSingle();
          if (threadMsg) conversationId = threadMsg.conversation_id;
        }

        // Otherwise open a new conversation.
        if (!conversationId) {
          const { data: newConv, error: convErr } = await supabaseAdmin
            .from("conversations")
            .insert({
              organization_id: organizationId,
              channel: "email" as const,
              channel_account_id: channelAccountId,
              customer_id: customerId,
              subject: evt.subject?.slice(0, 300) ?? "(no subject)",
              external_thread_id: evt.messageId,
              status: "open" as const,
              priority: "normal" as const,
              is_unread: true,
              last_message_at: new Date().toISOString(),
            } as never)
            .select("id")
            .maybeSingle();
          if (convErr || !newConv) return Response.json({ error: convErr?.message ?? "Failed" }, { status: 500 });
          conversationId = newConv.id;
        }

        // Sanitize + derive plain body.
        const safeHtml = evt.html ? sanitizeHtml(evt.html, SANITIZE_OPTS) : null;
        const rawText = evt.text?.trim() || (safeHtml ? htmlToText(safeHtml) : "") || "(empty message)";
        const plainBody = stripQuoted(rawText).slice(0, 50_000);

        const { data: msg, error: msgErr } = await supabaseAdmin
          .from("messages")
          .insert({
            conversation_id: conversationId,
            organization_id: organizationId,
            kind: "customer" as const,
            body: plainBody,
            html_body: safeHtml,
            subject: evt.subject?.slice(0, 300) ?? null,
            from_address: evt.from,
            to_addresses: toList,
            cc_addresses: evt.cc ?? null,
            in_reply_to: evt.inReplyTo ?? null,
            provider_message_id: evt.messageId,
            is_internal: false,
            delivery_status: "received" as const,
            author_name: evt.fromName?.trim() || evt.from,
          } as never)
          .select("id")
          .maybeSingle();
        if (msgErr) return Response.json({ error: msgErr.message }, { status: 500 });

        // Fill in processing outcome on the event row claimed by the gate.
        await supabaseAdmin.from("inbound_email_events").update({
          organization_id: organizationId,
          channel_account_id: channelAccountId,
          message_id: msg?.id ?? null,
        } as never).eq("provider_event_id", eventId);

        return Response.json({ ok: true, conversationId, messageId: msg?.id });
      },
    },
  },
});
