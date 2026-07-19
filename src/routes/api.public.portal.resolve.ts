// GET /api/public/portal/resolve?slug=<slug>
// Anonymous endpoint. Returns organization-safe portal branding for the given
// slug. Never exposes private customer or organization internals.
import { createFileRoute } from "@tanstack/react-router";
import { json } from "@/lib/portal/portal.server";

export const Route = createFileRoute("/api/public/portal/resolve")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const slug = url.searchParams.get("slug")?.trim().toLowerCase() ?? "";
        if (!slug || slug.length > 80 || !/^[a-z0-9-]+$/.test(slug)) {
          return json({ error: "invalid slug" }, { status: 400 });
        }
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data, error } = await supabaseAdmin.rpc("portal_resolve_public", { _slug: slug });
        if (error) return json({ error: "lookup failed" }, { status: 500 });
        const row = Array.isArray(data) ? data[0] : null;
        if (!row) return json({ error: "not_found" }, { status: 404 });
        if (!row.enabled) return json({ error: "portal_disabled" }, { status: 404 });
        return json({ portal: row });
      },
    },
  },
});
