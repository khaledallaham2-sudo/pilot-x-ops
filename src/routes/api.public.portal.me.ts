// GET /api/public/portal/me?slug=<slug>
// Returns the authenticated portal customer's minimal profile, or 401.
import { createFileRoute } from "@tanstack/react-router";
import { json, resolvePortalSession } from "@/lib/portal/portal.server";

export const Route = createFileRoute("/api/public/portal/me")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const slug = url.searchParams.get("slug")?.trim().toLowerCase() ?? "";
        if (!slug || !/^[a-z0-9-]+$/.test(slug)) return json({ error: "invalid" }, { status: 400 });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: portal } = await supabaseAdmin.rpc("portal_resolve_public", { _slug: slug });
        const p = Array.isArray(portal) ? portal[0] : null;
        if (!p || !p.enabled) return json({ error: "not_found" }, { status: 404 });

        const session = await resolvePortalSession(request, p.organization_id);
        if (!session) return json({ authenticated: false }, { status: 401 });

        const { data: customer } = await supabaseAdmin
          .from("customers")
          .select("id, full_name, email, phone, location")
          .eq("id", session.customerId)
          .eq("organization_id", session.organizationId)
          .maybeSingle();
        if (!customer) return json({ authenticated: false }, { status: 401 });

        return json({
          authenticated: true,
          customer,
          expiresAt: session.expiresAt,
        });
      },
    },
  },
});
