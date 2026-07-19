// GET /api/public/portal/conversations?slug=...
import { createFileRoute } from "@tanstack/react-router";
import { json, resolvePortalSession } from "@/lib/portal/portal.server";
import { listPortalConversations } from "@/lib/portal/portal-data.server";

export const Route = createFileRoute("/api/public/portal/conversations")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const slug = (url.searchParams.get("slug") ?? "").trim().toLowerCase();
        if (!slug || !/^[a-z0-9-]+$/.test(slug)) return json({ error: "invalid" }, { status: 400 });
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: portalRows } = await supabaseAdmin.rpc("portal_resolve_public", { _slug: slug });
        const p = Array.isArray(portalRows) ? portalRows[0] : null;
        if (!p || !p.enabled || !p.conversations_enabled) return json({ error: "unavailable" }, { status: 404 });
        const session = await resolvePortalSession(request, p.organization_id);
        if (!session) return json({ authenticated: false }, { status: 401 });
        const conversations = await listPortalConversations({ organizationId: session.organizationId, customerId: session.customerId });
        return json({ conversations });
      },
    },
  },
});
