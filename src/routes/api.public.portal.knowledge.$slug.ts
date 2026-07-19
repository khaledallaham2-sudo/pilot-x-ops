// GET /api/public/portal/knowledge/$slug?portal=<orgSlug>
// Returns a single published+public article by article slug.
import { createFileRoute } from "@tanstack/react-router";
import { json } from "@/lib/portal/portal.server";

export const Route = createFileRoute("/api/public/portal/knowledge/$slug")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const url = new URL(request.url);
        const portalSlug = url.searchParams.get("portal")?.trim().toLowerCase() ?? "";
        const articleSlug = params.slug?.toLowerCase();
        if (!portalSlug || !articleSlug) return json({ error: "invalid" }, { status: 400 });
        if (!/^[a-z0-9-]+$/.test(portalSlug) || articleSlug.length > 200) return json({ error: "invalid" }, { status: 400 });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: portal } = await supabaseAdmin.rpc("portal_resolve_public", { _slug: portalSlug });
        const p = Array.isArray(portal) ? portal[0] : null;
        if (!p || !p.enabled || !p.kb_enabled) return json({ error: "not_found" }, { status: 404 });

        const { data: article } = await supabaseAdmin
          .from("knowledge_articles")
          .select("id, title, slug, excerpt, body, updated_at, published_at")
          .eq("organization_id", p.organization_id)
          .eq("status", "published")
          .eq("visibility", "public")
          .ilike("slug", articleSlug)
          .limit(1)
          .maybeSingle();
        if (!article) return json({ error: "not_found" }, { status: 404 });

        // Fire-and-forget view event (best-effort)
        void supabaseAdmin.from("portal_events").insert({
          organization_id: p.organization_id,
          event_type: "kb_view",
          metadata: { article_id: article.id, slug: article.slug },
        } as never);

        // Related: 3 most recent other public articles
        const { data: related } = await supabaseAdmin
          .from("knowledge_articles")
          .select("id, title, slug, excerpt")
          .eq("organization_id", p.organization_id)
          .eq("status", "published")
          .eq("visibility", "public")
          .neq("id", article.id)
          .order("updated_at", { ascending: false })
          .limit(3);

        return json({ article, related: related ?? [] });
      },
    },
  },
});
