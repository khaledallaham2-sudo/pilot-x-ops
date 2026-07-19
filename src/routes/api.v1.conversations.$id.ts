import { createFileRoute } from "@tanstack/react-router";
import { withApi } from "@/lib/api-v1/handler.server";
import { apiOk, apiNotFound } from "@/lib/api-v1/envelope.server";
import { conversationRepr } from "@/lib/api-v1/repr";

export const Route = createFileRoute("/api/v1/conversations/$id")({
  server: {
    handlers: {
      GET: withApi({ scope: "conversations:read", bucket: "read", endpoint: "GET /conversations/:id", method: "GET" }, async (ctx) => {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data } = await supabaseAdmin.from("conversations").select("*").eq("id", ctx.params.id).maybeSingle();
        if (!data || (data as any).organization_id !== ctx.auth.organizationId) return apiNotFound();
        return apiOk(conversationRepr(data));
      }),
    },
  },
});
