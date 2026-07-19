// GET  /api/public/portal/conversations/$id?slug=...        → detail w/ visible messages
// POST /api/public/portal/conversations/$id?slug=... {body} → customer reply
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { clientIp, consumeRate, hashIp, json, resolvePortalSession } from "@/lib/portal/portal.server";
import { assertReplyable, getPortalConversation } from "@/lib/portal/portal-data.server";

const ReplySchema = z.object({ slug: z.string().min(1).max(80).regex(/^[a-z0-9-]+$/i), body: z.string().trim().min(1).max(8000) });

export const Route = createFileRoute("/api/public/portal/conversations/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const url = new URL(request.url);
        const slug = (url.searchParams.get("slug") ?? "").trim().toLowerCase();
        if (!slug || !/^[a-z0-9-]+$/.test(slug)) return json({ error: "invalid" }, { status: 400 });
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: portalRows } = await supabaseAdmin.rpc("portal_resolve_public", { _slug: slug });
        const p = Array.isArray(portalRows) ? portalRows[0] : null;
        if (!p || !p.enabled || !p.conversations_enabled) return json({ error: "unavailable" }, { status: 404 });
        const session = await resolvePortalSession(request, p.organization_id);
        if (!session) return json({ authenticated: false }, { status: 401 });
        const detail = await getPortalConversation(
          { organizationId: session.organizationId, customerId: session.customerId },
          params.id,
        );
        if (!detail) return json({ error: "not_found" }, { status: 404 });
        return json(detail);
      },

      POST: async ({ request, params }) => {
        let body: unknown;
        try { body = await request.json(); } catch { return json({ error: "invalid" }, { status: 400 }); }
        const parsed = ReplySchema.safeParse(body);
        if (!parsed.success) return json({ error: "invalid" }, { status: 400 });
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: portalRows } = await supabaseAdmin.rpc("portal_resolve_public", { _slug: parsed.data.slug.toLowerCase() });
        const p = Array.isArray(portalRows) ? portalRows[0] : null;
        if (!p || !p.enabled || !p.conversations_enabled) return json({ error: "unavailable" }, { status: 404 });
        const session = await resolvePortalSession(request, p.organization_id);
        if (!session) return json({ authenticated: false }, { status: 401 });

        // Rate limit: 20 replies / 5 min / customer
        const ipHash = hashIp(clientIp(request)) ?? "anon";
        const key = `reply:${session.customerId}:${ipHash}`;
        const guard = await consumeRate(session.organizationId, key, "reply", 300, 20);
        if (!guard.allowed) return json({ error: "rate_limited" }, { status: 429 });

        const conv = await assertReplyable(
          { organizationId: session.organizationId, customerId: session.customerId },
          params.id,
        );
        if (!conv) return json({ error: "not_replyable" }, { status: 403 });

        const { data: customer } = await supabaseAdmin
          .from("customers").select("full_name").eq("id", session.customerId).maybeSingle();

        const { data: msg, error: mErr } = await supabaseAdmin
          .from("messages")
          .insert({
            conversation_id: conv.id,
            organization_id: conv.organization_id,
            kind: "customer",
            body: parsed.data.body,
            is_internal: false,
            author_name: customer?.full_name ?? "Customer",
            delivery_status: "delivered",
          } as never)
          .select("id, created_at")
          .single();
        if (mErr || !msg) return json({ error: "send_failed" }, { status: 500 });

        // Reopen if resolved (never touch closed — already blocked by assertReplyable via status='closed'? we allow resolved)
        const updates: Record<string, unknown> = {
          last_message_at: msg.created_at,
          last_message_preview: parsed.data.body.slice(0, 200),
          is_unread: true,
        };
        if (conv.status === "resolved") updates.status = "open";
        await supabaseAdmin.from("conversations").update(updates as never).eq("id", conv.id);

        // Notify assignee (if any) that the customer replied
        const { data: convFull } = await supabaseAdmin
          .from("conversations").select("assigned_user_id, subject").eq("id", conv.id).maybeSingle();
        if (convFull?.assigned_user_id) {
          await supabaseAdmin.from("notifications").insert({
            organization_id: conv.organization_id,
            user_id: convFull.assigned_user_id,
            kind: "portal_reply",
            title: "Customer replied via portal",
            body: parsed.data.body.slice(0, 200),
            link: `/app/inbox?c=${conv.id}`,
          } as never);
        }

        await supabaseAdmin.from("portal_events").insert({
          organization_id: conv.organization_id,
          customer_id: session.customerId,
          event_type: "conversation_reply",
          metadata: { conversation_id: conv.id },
        } as never);

        return json({ ok: true, id: msg.id, at: msg.created_at });
      },
    },
  },
});
