import { createFileRoute } from "@tanstack/react-router";
import { withApi } from "@/lib/api-v1/handler.server";
import { apiOk, apiError, apiNotFound } from "@/lib/api-v1/envelope.server";
import { tagRepr } from "@/lib/api-v1/repr";
import { auditApi } from "@/lib/api-v1/audit.server";
import { rejectOrgFields, rejectUnknownFields } from "@/lib/api-v1/validate";

const ALLOWED = ["tag_id", "name", "create_if_missing", "color"] as const;

export const Route = createFileRoute("/api/v1/conversations/$id/tags")({
  server: {
    handlers: {
      POST: withApi<Record<string, unknown>>({
        scope: "tags:write", bucket: "write", endpoint: "POST /conversations/:id/tags", method: "POST",
        validate: (b) => {
          const body = (b ?? {}) as Record<string, unknown>;
          rejectOrgFields(body);
          rejectUnknownFields(body, ALLOWED as unknown as string[]);
          if (!body.tag_id && !body.name) {
            const e: any = new Error("Either `tag_id` or `name` is required"); e.status = 400; e.code = "validation_failed"; throw e;
          }
          return body;
        },
      }, async (ctx) => {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: conv } = await supabaseAdmin.from("conversations").select("id, organization_id").eq("id", ctx.params.id).maybeSingle();
        if (!conv || (conv as any).organization_id !== ctx.auth.organizationId) return apiNotFound();

        let tagId = ctx.body.tag_id as string | undefined;
        if (tagId) {
          const { data: t } = await supabaseAdmin.from("tags").select("*").eq("id", tagId).maybeSingle();
          if (!t || (t as any).organization_id !== ctx.auth.organizationId) return apiError(400, "invalid_request", "tag_id does not belong to your organization");
        } else if (ctx.body.name) {
          const name = String(ctx.body.name).trim().slice(0, 60);
          if (!name) return apiError(400, "invalid_request", "Invalid tag name");
          const { data: existing } = await supabaseAdmin.from("tags").select("*")
            .eq("organization_id", ctx.auth.organizationId).eq("name", name).maybeSingle();
          if (existing) tagId = (existing as any).id;
          else if (ctx.body.create_if_missing === true) {
            const { data: created, error } = await supabaseAdmin.from("tags").insert({
              organization_id: ctx.auth.organizationId, name,
              color: (ctx.body.color as string) ?? null,
            }).select("*").maybeSingle();
            if (error || !created) return apiError(500, "internal_error", "Failed to create tag");
            tagId = (created as any).id;
          } else return apiError(404, "not_found", "Tag not found; pass create_if_missing:true to create it");
        }

        const { error: linkErr } = await supabaseAdmin.from("entity_tags").upsert({
          organization_id: ctx.auth.organizationId, tag_id: tagId!,
          entity_type: "conversation", entity_id: ctx.params.id,
        }, { onConflict: "tag_id,entity_type,entity_id" });
        if (linkErr) return apiError(500, "internal_error", "Failed to attach tag");
        const { data: tag } = await supabaseAdmin.from("tags").select("*").eq("id", tagId!).maybeSingle();
        void auditApi({ auth: ctx.auth, action: "api.conversation.tagged", entityType: "conversation", entityId: ctx.params.id, metadata: { tag_id: tagId } });
        return apiOk(tagRepr(tag));
      }),
    },
  },
});
