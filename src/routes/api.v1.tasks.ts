import { createFileRoute } from "@tanstack/react-router";
import { withApi } from "@/lib/api-v1/handler.server";
import { apiList, apiOk, apiError } from "@/lib/api-v1/envelope.server";
import { taskRepr } from "@/lib/api-v1/repr";
import { auditApi } from "@/lib/api-v1/audit.server";
import { clampLimit, decodeCursor, encodeCursor } from "@/lib/api-v1/cursor";
import { memberBelongsToOrg } from "@/lib/api-v1/refs.server";
import { rejectOrgFields, rejectUnknownFields } from "@/lib/api-v1/validate";

const T_STATUS = ["todo", "in_progress", "done"];
const T_PRIORITY = ["low", "normal", "high", "urgent"];
const ALLOWED = ["title", "description", "priority", "assigned_user_id", "due_at"] as const;

export const Route = createFileRoute("/api/v1/tasks")({
  server: {
    handlers: {
      GET: withApi({ scope: "tasks:read", bucket: "read", endpoint: "GET /tasks", method: "GET" }, async (ctx) => {
        const limit = clampLimit(ctx.url.searchParams.get("limit"));
        const cursor = decodeCursor(ctx.url.searchParams.get("cursor"));
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        let q = supabaseAdmin.from("tasks").select("*")
          .eq("organization_id", ctx.auth.organizationId)
          .order("created_at", { ascending: false }).order("id", { ascending: false })
          .limit(limit + 1);
        if (cursor) q = q.or(`created_at.lt.${cursor.t},and(created_at.eq.${cursor.t},id.lt.${cursor.i})`);
        const st = ctx.url.searchParams.get("status");
        if (st) { if (!T_STATUS.includes(st)) return apiError(400, "invalid_request", "Invalid status"); q = q.eq("status", st as any); }
        const { data, error } = await q;
        if (error) return apiError(500, "internal_error", "Failed to list tasks");
        const rows = (data ?? []) as any[];
        const hasMore = rows.length > limit;
        const page = rows.slice(0, limit);
        const last = page.at(-1);
        return apiList(page.map(taskRepr), {
          limit, has_more: hasMore,
          next_cursor: hasMore && last ? encodeCursor({ t: last.created_at, i: last.id }) : null,
        });
      }),
      POST: withApi<Record<string, unknown>>({
        scope: "tasks:write", bucket: "write", endpoint: "POST /tasks", method: "POST", idempotent: true,
        validate: (b) => {
          const body = (b ?? {}) as Record<string, unknown>;
          rejectOrgFields(body);
          rejectUnknownFields(body, ALLOWED as unknown as string[]);
          if (typeof body.title !== "string" || body.title.trim().length === 0 || body.title.length > 300) {
            const e: any = new Error("`title` is required"); e.status = 400; e.code = "validation_failed"; throw e;
          }
          if (body.priority != null && !T_PRIORITY.includes(body.priority as string)) { const e: any = new Error("Invalid priority"); e.status = 400; e.code = "validation_failed"; throw e; }
          return body;
        },
      }, async (ctx) => {
        const b = ctx.body;
        if (b.assigned_user_id && !(await memberBelongsToOrg(b.assigned_user_id as string, ctx.auth))) {
          return apiError(400, "invalid_request", "assigned_user_id is not a member of your organization");
        }
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data, error } = await supabaseAdmin.from("tasks").insert({
          organization_id: ctx.auth.organizationId,
          title: b.title, description: b.description ?? null,
          priority: b.priority ?? "normal", status: "todo",
          assigned_user_id: b.assigned_user_id ?? null,
          due_at: b.due_at ?? null,
        } as any).select("*").maybeSingle();
        if (error || !data) return apiError(500, "internal_error", "Failed to create task");
        void auditApi({ auth: ctx.auth, action: "api.task.created", entityType: "task", entityId: (data as any).id });
        return apiOk(taskRepr(data), { status: 201 });
      }),
    },
  },
});
