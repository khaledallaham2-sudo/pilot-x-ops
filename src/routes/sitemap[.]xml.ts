import { createFileRoute } from "@tanstack/react-router";

// Sitemap includes:
//  - Public marketing routes
//  - For every enabled portal with allow_public_indexing=true:
//      /portal/<slug>, /portal/<slug>/kb, and each public+published article.
// Uses the service-role admin client (server-only) to enumerate rows; no
// customer PII is emitted — only titles, slugs, and updated timestamps.

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const origin = new URL(request.url).origin;
        const urls: Array<{ loc: string; changefreq: string; priority: string; lastmod?: string }> = [
          { loc: `${origin}/`, changefreq: "weekly", priority: "1.0" },
          { loc: `${origin}/login`, changefreq: "monthly", priority: "0.5" },
          { loc: `${origin}/signup`, changefreq: "monthly", priority: "0.9" },
        ];

        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          // Enabled + indexable portals joined to their orgs.
          const { data: portals } = await supabaseAdmin
            .from("portal_settings")
            .select("organization_id, enabled, kb_enabled, allow_public_indexing, updated_at")
            .eq("enabled", true)
            .eq("allow_public_indexing", true);
          const orgIds = (portals ?? []).map((p) => p.organization_id);
          if (orgIds.length) {
            const { data: orgs } = await supabaseAdmin
              .from("organizations").select("id, slug").in("id", orgIds);
            const bySlug = new Map((orgs ?? []).filter((o) => !!o.slug).map((o) => [o.id, o.slug as string]));
            for (const p of portals ?? []) {
              const slug = bySlug.get(p.organization_id);
              if (!slug) continue;
              urls.push({ loc: `${origin}/portal/${slug}`, changefreq: "weekly", priority: "0.6", lastmod: p.updated_at ?? undefined });
              if (p.kb_enabled) urls.push({ loc: `${origin}/portal/${slug}/kb`, changefreq: "weekly", priority: "0.6" });
            }
            const kbEnabledOrgs = (portals ?? []).filter((p) => p.kb_enabled).map((p) => p.organization_id);
            if (kbEnabledOrgs.length) {
              const { data: articles } = await supabaseAdmin
                .from("knowledge_articles")
                .select("organization_id, slug, id, updated_at")
                .in("organization_id", kbEnabledOrgs)
                .eq("visibility", "public")
                .eq("status", "published")
                .limit(5000);
              for (const a of articles ?? []) {
                const slug = bySlug.get(a.organization_id);
                if (!slug) continue;
                const kbSlug = a.slug ?? a.id;
                urls.push({ loc: `${origin}/portal/${slug}/kb/${kbSlug}`, changefreq: "weekly", priority: "0.5", lastmod: a.updated_at ?? undefined });
              }
            }
          }
        } catch { /* fail-open: emit static routes */ }

        const body = urls.map((u) => `  <url>\n    <loc>${escapeXml(u.loc)}</loc>${u.lastmod ? `\n    <lastmod>${u.lastmod}</lastmod>` : ""}\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`).join("\n");
        const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>`;
        return new Response(xml, { headers: { "Content-Type": "application/xml", "Cache-Control": "public, max-age=1800" } });
      },
    },
  },
});

function escapeXml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
