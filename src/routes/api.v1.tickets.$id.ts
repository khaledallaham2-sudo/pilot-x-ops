import { createFileRoute } from "@tanstack/react-router";
import { withApi } from "@/lib/api-v1/handler.server";
import { apiOk, apiError, apiNotFound } from "@/lib/api-v1/envelope.server";
import { ticketRepr } from "@/lib/api-v1/repr";
import { auditApi } from "@/lib/api-v1/audit.server";
import { belongsToOrg, memberBelongsToOrg } from "@/lib/api-v1/refs.server";
import { rejectOrgFields, rejectUnknownFields } from "@/lib/api-v1/validate";

const T_STATUS = ["open", "in_progress", "waiting_customer", "waiting_internal", "resolved", "closed"];
const T_PRIORITY = ["low", "normal", "high", "urgent"];
const ALLOWED = ["title", "description", "status", "priority", "assigned_team_id", "assigned_user_id", "due_at"] as const;

async function load(id: string, orgId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin.from("tickets").select("*").eq("id", id).maybeSingle();
  if (!data || (data as any).organization_id !== orgId) return null;
  return data;
}

export const Route = createFileRoute("/api/v1/tickets/$id")({
  server: {
    handlers: {
      GET: withApi({ scope: "tickets:read", bucket: "read", endpoint: "GET /tickets/:id", method: "GET" }, async (ctx) => {
        const row = await load(ctx.params.id, ctx.auth.organizationId);
        if (!row) return apiNotFound();
        return apiOk(ticketRepr(row));
      }),
      PATCH: withApi<Record<string, unknown>>({
        scope: "tickets:write", bucket: "write", endpoint: "PATCH /tickets/:id", method: "PATCH",
        validate: (b) => {
          const body = (b ?? {}) as Record<string, unknown>;
          rejectOrgFields(body);
          rejectUnknownFields(body, ALLOWED as unknown as string[]);
          if (body.status != null && !T_STATUS.includes(body.status as string)) { const e: any = new Error("Invalid status"); e.status = 400; e.code = "validation_failed"; throw e; }
          if (body.priority != null && !T_PRIORITY.includes(body.priority as string)) { const e: any = new Error("Invalid priority"); e.status = 400; e.code = "validation_failed"; throw e; }
          return body;
        },
      }, async (ctx) => {
        const row = await load(ctx.params.id, ctx.auth.organizationId);
        if (!row) return apiNotFound();
        const b = ctx.body;
        if (b.assigned_team_id && !(await belongsToOrg("teams", b.assigned_team_id as string, ctx.auth))) return apiError(400, "invalid_request", "assigned_team_id does not belong to your organization");
        if (b.assigned_user_id && !(await memberBelongsToOrg(b.assigned_user_id as string, ctx.auth))) return apiError(400, "invalid_request", "assigned_user_id is not a member of your organization");
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data, error } = await supabaseAdmin.from("tickets").update(b as any)
          .eq("id", ctx.params.id).eq("organization_id", ctx.auth.organizationId).select("*").maybeSingle();
        if (error || !data) return apiError(500, "internal_error", "Failed to update ticket");
        void auditApi({ auth: ctx.auth, action: "api.ticket.updated", entityType: "ticket", entityId: (data as any).id, metadata: { fields: Object.keys(b) } });
        return apiOk(ticketRepr(data));
      }),
    },
  },
});
