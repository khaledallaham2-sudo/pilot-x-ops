import { createFileRoute } from "@tanstack/react-router";
import { withApi } from "@/lib/api-v1/handler.server";
import { apiOk, apiError, apiNotFound } from "@/lib/api-v1/envelope.server";
import { taskRepr } from "@/lib/api-v1/repr";
import { auditApi } from "@/lib/api-v1/audit.server";
import { memberBelongsToOrg } from "@/lib/api-v1/refs.server";
import { rejectOrgFields, rejectUnknownFields } from "@/lib/api-v1/validate";

const T_STATUS = ["todo", "in_progress", "done"];
const T_PRIORITY = ["low", "normal", "high", "urgent"];
const ALLOWED = ["title", "description", "status", "priority", "assigned_user_id", "due_at"] as const;

export const Route = createFileRoute("/api/v1/tasks/$id")({
  server: {
    handlers: {
      PATCH: withApi<Record<string, unknown>>({
        scope: "tasks:write", bucket: "write", endpoint: "PATCH /tasks/:id", method: "PATCH",
        validate: (b) => {
          const body = (b ?? {}) as Record<string, unknown>;
          rejectOrgFields(body);
          rejectUnknownFields(body, ALLOWED as unknown as string[]);
          if (body.status != null && !T_STATUS.includes(body.status as string)) { const e: any = new Error("Invalid status"); e.status = 400; e.code = "validation_failed"; throw e; }
          if (body.priority != null && !T_PRIORITY.includes(body.priority as string)) { const e: any = new Error("Invalid priority"); e.status = 400; e.code = "validation_failed"; throw e; }
          return body;
        },
      }, async (ctx) => {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: existing } = await supabaseAdmin.from("tasks").select("id, organization_id").eq("id", ctx.params.id).maybeSingle();
        if (!existing || (existing as any).organization_id !== ctx.auth.organizationId) return apiNotFound();
        const b = ctx.body;
        if (b.assigned_user_id && !(await memberBelongsToOrg(b.assigned_user_id as string, ctx.auth))) return apiError(400, "invalid_request", "assigned_user_id is not a member of your organization");
        const { data, error } = await supabaseAdmin.from("tasks").update(b as any)
          .eq("id", ctx.params.id).eq("organization_id", ctx.auth.organizationId).select("*").maybeSingle();
        if (error || !data) return apiError(500, "internal_error", "Failed to update task");
        void auditApi({ auth: ctx.auth, action: "api.task.updated", entityType: "task", entityId: (data as any).id });
        return apiOk(taskRepr(data));
      }),
    },
  },
});
