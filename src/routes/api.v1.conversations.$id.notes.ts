import { createFileRoute } from "@tanstack/react-router";
import { withApi } from "@/lib/api-v1/handler.server";
import { apiOk, apiError, apiNotFound } from "@/lib/api-v1/envelope.server";
import { messageRepr } from "@/lib/api-v1/repr";
import { auditApi } from "@/lib/api-v1/audit.server";
import { rejectOrgFields, rejectUnknownFields } from "@/lib/api-v1/validate";

const ALLOWED = ["body", "author_name"] as const;

export const Route = createFileRoute("/api/v1/conversations/$id/notes")({
  server: {
    handlers: {
      POST: withApi<Record<string, unknown>>({
        scope: "messages:write", bucket: "write", endpoint: "POST /conversations/:id/notes", method: "POST",
        idempotent: true, maxBodyBytes: 128 * 1024,
        validate: (b) => {
          const body = (b ?? {}) as Record<string, unknown>;
          rejectOrgFields(body);
          rejectUnknownFields(body, ALLOWED as unknown as string[]);
          if (typeof body.body !== "string" || body.body.trim().length === 0 || body.body.length > 32_000) {
            const e: any = new Error("`body` is required (1-32000 chars)"); e.status = 400; e.code = "validation_failed"; throw e;
          }
          return body;
        },
      }, async (ctx) => {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: conv } = await supabaseAdmin.from("conversations").select("id, organization_id").eq("id", ctx.params.id).maybeSingle();
        if (!conv || (conv as any).organization_id !== ctx.auth.organizationId) return apiNotFound();
        const { data, error } = await supabaseAdmin.from("messages").insert({
          conversation_id: ctx.params.id,
          organization_id: ctx.auth.organizationId,
          kind: "note",
          body: ctx.body.body,
          author_name: ctx.body.author_name ?? `API (${ctx.auth.keyPrefix})`,
          is_internal: true, // notes MUST always be internal
        } as any).select("*").maybeSingle();
        if (error || !data) return apiError(500, "internal_error", "Failed to create note");
        void auditApi({ auth: ctx.auth, action: "api.note.created", entityType: "message", entityId: (data as any).id, metadata: { conversation_id: ctx.params.id } });
        return apiOk(messageRepr(data), { status: 201 });
      }),
    },
  },
});
