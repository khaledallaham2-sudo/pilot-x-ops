// GET /api/public/portal/tickets/$id?slug=...  → ticket + customer-visible comments only
import { createFileRoute } from "@tanstack/react-router";
import { json, resolvePortalSession } from "@/lib/portal/portal.server";
import { getPortalTicket } from "@/lib/portal/portal-data.server";

export const Route = createFileRoute("/api/public/portal/tickets/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const url = new URL(request.url);
        const slug = (url.searchParams.get("slug") ?? "").trim().toLowerCase();
        if (!slug || !/^[a-z0-9-]+$/.test(slug)) return json({ error: "invalid" }, { status: 400 });
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: portalRows } = await supabaseAdmin.rpc("portal_resolve_public", { _slug: slug });
        const p = Array.isArray(portalRows) ? portalRows[0] : null;
        if (!p || !p.enabled || !p.tickets_enabled) return json({ error: "unavailable" }, { status: 404 });
        const session = await resolvePortalSession(request, p.organization_id);
        if (!session) return json({ authenticated: false }, { status: 401 });
        const detail = await getPortalTicket(
          { organizationId: session.organizationId, customerId: session.customerId },
          params.id,
        );
        if (!detail) return json({ error: "not_found" }, { status: 404 });
        return json(detail);
      },
    },
  },
});
