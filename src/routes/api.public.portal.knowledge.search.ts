// GET /api/public/portal/knowledge/search?slug=<slug>&q=<query>
// Full-text search restricted to published + public articles for the given org.
import { createFileRoute } from "@tanstack/react-router";
import { json } from "@/lib/portal/portal.server";

export const Route = createFileRoute("/api/public/portal/knowledge/search")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const slug = url.searchParams.get("slug")?.trim().toLowerCase() ?? "";
        const q = (url.searchParams.get("q") ?? "").trim().slice(0, 200);
        if (!slug || !/^[a-z0-9-]+$/.test(slug)) return json({ error: "invalid" }, { status: 400 });
        if (!q) return json({ results: [] });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: portal } = await supabaseAdmin.rpc("portal_resolve_public", { _slug: slug });
        const p = Array.isArray(portal) ? portal[0] : null;
        if (!p || !p.enabled || !p.kb_enabled) return json({ error: "not_found" }, { status: 404 });

        // Use ILIKE across safe columns; falls through to FTS index when
        // Postgres planner picks it up. Restricted to public + published — the
        // partial FTS index enforces this too.
        // Contains-match pattern: escapePostgrestContainsValue builds on
        // escapePostgrestLikeValue (user %/_ stay escaped) and adds the real
        // wildcards outside the escaped fragment.
        const { escapePostgrestContainsValue } = await import("@/lib/postgrest-escape");
        const pattern = escapePostgrestContainsValue(q);
        const { data: articles } = await supabaseAdmin
          .from("knowledge_articles")
          .select("id, title, slug, excerpt, updated_at")
          .eq("organization_id", p.organization_id)
          .eq("status", "published")
          .eq("visibility", "public")
          .or(`title.ilike.${pattern},excerpt.ilike.${pattern},body.ilike.${pattern}`)
          .order("updated_at", { ascending: false })
          .limit(25);

        return json({ results: articles ?? [] });
      },
    },
  },
});
