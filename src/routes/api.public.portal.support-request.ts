// POST /api/public/portal/support-request  { slug, subject, body, priority? }
// Creates a customer_portal conversation + first message + linked ticket,
// scoped exclusively to the authenticated portal session's org/customer.
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { clientIp, consumeRate, hashIp, json, resolvePortalSession } from "@/lib/portal/portal.server";

const Schema = z.object({
  slug: z.string().min(1).max(80).regex(/^[a-z0-9-]+$/i),
  subject: z.string().trim().min(3).max(200),
  body: z.string().trim().min(3).max(8000),
  priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
});

export const Route = createFileRoute("/api/public/portal/support-request")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: unknown;
        try { body = await request.json(); } catch { return json({ error: "invalid" }, { status: 400 }); }
        const parsed = Schema.safeParse(body);
        if (!parsed.success) return json({ error: "invalid" }, { status: 400 });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: portalRows } = await supabaseAdmin.rpc("portal_resolve_public", { _slug: parsed.data.slug.toLowerCase() });
        const p = Array.isArray(portalRows) ? portalRows[0] : null;
        if (!p || !p.enabled || !p.new_request_enabled) return json({ error: "unavailable" }, { status: 404 });

        const session = await resolvePortalSession(request, p.organization_id);
        if (!session) return json({ authenticated: false }, { status: 401 });

        // Rate limit: 5 new requests / hour / customer
        const ipHash = hashIp(clientIp(request)) ?? "anon";
        const key = `req:${session.customerId}:${ipHash}`;
        const guard = await consumeRate(session.organizationId, key, "support_request", 3600, 5);
        if (!guard.allowed) return json({ error: "rate_limited" }, { status: 429 });

        const { data: customer } = await supabaseAdmin
          .from("customers").select("id, full_name, company_id").eq("id", session.customerId).maybeSingle();
        if (!customer) return json({ error: "no_customer" }, { status: 500 });

        // 1) Create conversation (customer_portal channel)
        const { data: conv, error: cErr } = await supabaseAdmin
          .from("conversations")
          .insert({
            organization_id: session.organizationId,
            customer_id: session.customerId,
            subject: parsed.data.subject,
            channel: "customer_portal",
            status: "open",
            priority: parsed.data.priority ?? "normal",
            is_unread: true,
            last_message_preview: parsed.data.body.slice(0, 200),
          } as never)
          .select("id, organization_id")
          .single();
        if (cErr || !conv) return json({ error: "create_failed" }, { status: 500 });

        // 2) First message
        await supabaseAdmin.from("messages").insert({
          conversation_id: conv.id,
          organization_id: conv.organization_id,
          kind: "customer",
          body: parsed.data.body,
          is_internal: false,
          author_name: customer.full_name,
          delivery_status: "delivered",
        } as never);

        // 3) Ticket
        const { data: ticket, error: tErr } = await supabaseAdmin
          .from("tickets")
          .insert({
            organization_id: session.organizationId,
            customer_id: session.customerId,
            company_id: customer.company_id ?? null,
            conversation_id: conv.id,
            title: parsed.data.subject,
            description: parsed.data.body.slice(0, 2000),
            status: "open",
            priority: parsed.data.priority ?? "normal",
          } as never)
          .select("id, number")
          .maybeSingle();
        // Conversation + message already exist, so don't fail the request —
        // but never report a failed ticket insert as success.
        if (tErr) console.error("portal support-request: ticket insert failed", tErr.message);

        // 4) Fan-out notifications to org owners/admins
        const { data: managers } = await supabaseAdmin
          .from("organization_members")
          .select("user_id")
          .eq("organization_id", session.organizationId)
          .eq("status", "active")
          .in("role", ["owner", "admin", "manager"]);
        if (managers && managers.length) {
          await supabaseAdmin.from("notifications").insert(
            managers.map((m) => ({
              organization_id: session.organizationId,
              user_id: m.user_id,
              kind: "portal_new_request",
              title: "New support request",
              body: parsed.data.subject,
              link: `/app/inbox?c=${conv.id}`,
            })) as never,
          );
        }

        await supabaseAdmin.from("portal_events").insert({
          organization_id: session.organizationId,
          customer_id: session.customerId,
          event_type: "support_request_created",
          metadata: { conversation_id: conv.id, ticket_id: ticket?.id ?? null },
        } as never);

        return json({ ok: true, conversationId: conv.id, ticketNumber: ticket?.number ?? null, ticketCreated: !tErr });
      },
    },
  },
});
