// GET /api/public/portal/knowledge?slug=<slug>
// Public knowledge listing for a portal. Only published+public articles.
import { createFileRoute } from "@tanstack/react-router";
import { json } from "@/lib/portal/portal.server";

export const Route = createFileRoute("/api/public/portal/knowledge")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const slug = url.searchParams.get("slug")?.trim().toLowerCase() ?? "";
        if (!slug || !/^[a-z0-9-]+$/.test(slug)) return json({ error: "invalid" }, { status: 400 });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: portal } = await supabaseAdmin.rpc("portal_resolve_public", { _slug: slug });
        const p = Array.isArray(portal) ? portal[0] : null;
        if (!p || !p.enabled || !p.kb_enabled) return json({ error: "not_found" }, { status: 404 });

        const { data: articles } = await supabaseAdmin
          .from("knowledge_articles")
          .select("id, title, slug, excerpt, updated_at, published_at")
          .eq("organization_id", p.organization_id)
          .eq("status", "published")
          .eq("visibility", "public")
          .order("updated_at", { ascending: false })
          .limit(200);

        return json({
          portal: {
            organization_name: p.organization_name,
            portal_name: p.portal_name,
            brand_color: p.brand_color,
            logo_url: p.logo_url,
            welcome_message: p.welcome_message,
            allow_public_indexing: p.allow_public_indexing,
          },
          articles: articles ?? [],
        });
      },
    },
  },
});
