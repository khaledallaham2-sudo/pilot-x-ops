import { createFileRoute } from "@tanstack/react-router";
import { withApi } from "@/lib/api-v1/handler.server";
import { apiList, apiOk, apiError } from "@/lib/api-v1/envelope.server";
import { ticketRepr } from "@/lib/api-v1/repr";
import { auditApi } from "@/lib/api-v1/audit.server";
import { clampLimit, decodeCursor, encodeCursor } from "@/lib/api-v1/cursor";
import { belongsToOrg, memberBelongsToOrg } from "@/lib/api-v1/refs.server";
import { rejectOrgFields, rejectUnknownFields } from "@/lib/api-v1/validate";

const T_STATUS = ["open", "in_progress", "waiting_customer", "waiting_internal", "resolved", "closed"];
const T_PRIORITY = ["low", "normal", "high", "urgent"];
const ALLOWED = ["title", "description", "customer_id", "company_id", "conversation_id", "priority", "assigned_team_id", "assigned_user_id", "due_at"] as const;

function isUuid(v: unknown): v is string { return typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v); }

export const Route = createFileRoute("/api/v1/tickets")({
  server: {
    handlers: {
      GET: withApi({ scope: "tickets:read", bucket: "read", endpoint: "GET /tickets", method: "GET" }, async (ctx) => {
        const p = ctx.url.searchParams;
        const limit = clampLimit(p.get("limit"));
        const cursor = decodeCursor(p.get("cursor"));
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        let q = supabaseAdmin.from("tickets").select("*")
          .eq("organization_id", ctx.auth.organizationId)
          .order("created_at", { ascending: false }).order("id", { ascending: false })
          .limit(limit + 1);
        if (cursor) q = q.or(`created_at.lt.${cursor.t},and(created_at.eq.${cursor.t},id.lt.${cursor.i})`);
        const st = p.get("status"); if (st) { if (!T_STATUS.includes(st)) return apiError(400, "invalid_request", "Invalid status"); q = q.eq("status", st as any); }
        const pr = p.get("priority"); if (pr) { if (!T_PRIORITY.includes(pr)) return apiError(400, "invalid_request", "Invalid priority"); q = q.eq("priority", pr as any); }
        for (const key of ["customer_id", "company_id", "assigned_user_id", "assigned_team_id"] as const) {
          const v = p.get(key); if (v) { if (!isUuid(v)) return apiError(400, "invalid_request", `Invalid ${key}`); q = q.eq(key, v); }
        }
        const { data, error } = await q;
        if (error) return apiError(500, "internal_error", "Failed to list tickets");
        const rows = (data ?? []) as any[];
        const hasMore = rows.length > limit;
        const page = rows.slice(0, limit);
        const last = page.at(-1);
        return apiList(page.map(ticketRepr), {
          limit, has_more: hasMore,
          next_cursor: hasMore && last ? encodeCursor({ t: last.created_at, i: last.id }) : null,
        });
      }),
      POST: withApi<Record<string, unknown>>({
        scope: "tickets:write", bucket: "write", endpoint: "POST /tickets", method: "POST", idempotent: true,
        validate: (b) => {
          const body = (b ?? {}) as Record<string, unknown>;
          rejectOrgFields(body);
          rejectUnknownFields(body, ALLOWED as unknown as string[]);
          if (typeof body.title !== "string" || body.title.trim().length === 0 || body.title.length > 300) {
            const e: any = new Error("`title` is required"); e.status = 400; e.code = "validation_failed"; throw e;
          }
          if (body.priority != null && !T_PRIORITY.includes(body.priority as string)) {
            const e: any = new Error("Invalid `priority`"); e.status = 400; e.code = "validation_failed"; throw e;
          }
          return body;
        },
      }, async (ctx) => {
        const b = ctx.body;
        for (const [k, tbl] of [["customer_id", "customers"], ["company_id", "companies"], ["conversation_id", "conversations"], ["assigned_team_id", "teams"]] as const) {
          if (b[k] && !(await belongsToOrg(tbl as any, b[k] as string, ctx.auth))) {
            return apiError(400, "invalid_request", `${k} does not belong to your organization`);
          }
        }
        if (b.assigned_user_id && !(await memberBelongsToOrg(b.assigned_user_id as string, ctx.auth))) {
          return apiError(400, "invalid_request", "assigned_user_id is not a member of your organization");
        }
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data, error } = await supabaseAdmin.from("tickets").insert({
          organization_id: ctx.auth.organizationId,
          title: b.title, description: b.description ?? null,
          customer_id: b.customer_id ?? null, company_id: b.company_id ?? null,
          conversation_id: b.conversation_id ?? null,
          priority: b.priority ?? "normal", status: "open",
          assigned_team_id: b.assigned_team_id ?? null,
          assigned_user_id: b.assigned_user_id ?? null,
          due_at: b.due_at ?? null,
        } as any).select("*").maybeSingle();
        if (error || !data) return apiError(500, "internal_error", "Failed to create ticket");
        void auditApi({ auth: ctx.auth, action: "api.ticket.created", entityType: "ticket", entityId: (data as any).id });
        return apiOk(ticketRepr(data), { status: 201 });
      }),
    },
  },
});
