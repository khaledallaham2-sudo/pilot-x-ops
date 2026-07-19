import { createFileRoute } from "@tanstack/react-router";
import { withApi } from "@/lib/api-v1/handler.server";
import { apiOk, apiNotFound } from "@/lib/api-v1/envelope.server";
import { auditApi } from "@/lib/api-v1/audit.server";

export const Route = createFileRoute("/api/v1/conversations/$id/tags/$tagId")({
  server: {
    handlers: {
      DELETE: withApi({ scope: "tags:write", bucket: "write", endpoint: "DELETE /conversations/:id/tags/:tagId", method: "DELETE", parseBody: false }, async (ctx) => {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: conv } = await supabaseAdmin.from("conversations").select("organization_id").eq("id", ctx.params.id).maybeSingle();
        if (!conv || (conv as any).organization_id !== ctx.auth.organizationId) return apiNotFound();
        const { data: tag } = await supabaseAdmin.from("tags").select("organization_id").eq("id", ctx.params.tagId).maybeSingle();
        if (!tag || (tag as any).organization_id !== ctx.auth.organizationId) return apiNotFound();
        await supabaseAdmin.from("entity_tags").delete()
          .eq("organization_id", ctx.auth.organizationId)
          .eq("tag_id", ctx.params.tagId).eq("entity_type", "conversation").eq("entity_id", ctx.params.id);
        void auditApi({ auth: ctx.auth, action: "api.conversation.untagged", entityType: "conversation", entityId: ctx.params.id, metadata: { tag_id: ctx.params.tagId } });
        return apiOk({ removed: true });
      }),
    },
  },
});
