// POST /api/public/portal/logout  — revokes the current portal session (if any)
import { createFileRoute } from "@tanstack/react-router";
import { buildClearCookie, hashToken, json, readPortalCookie } from "@/lib/portal/portal.server";

export const Route = createFileRoute("/api/public/portal/logout")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const token = readPortalCookie(request);
        if (token) {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          await supabaseAdmin
            .from("portal_sessions")
            .update({ consumed_at: new Date().toISOString() } as never)
            .eq("token_hash", hashToken(token))
            .eq("purpose", "session")
            .is("consumed_at", null);
        }
        const headers = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store" });
        headers.append("Set-Cookie", buildClearCookie());
        return new Response(JSON.stringify({ ok: true }), { headers });
      },
    },
  },
});
