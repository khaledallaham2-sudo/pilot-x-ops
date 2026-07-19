import { createFileRoute } from "@tanstack/react-router";
import { withApi } from "@/lib/api-v1/handler.server";
import { apiList, apiOk, apiError } from "@/lib/api-v1/envelope.server";
import { conversationRepr } from "@/lib/api-v1/repr";
import { auditApi } from "@/lib/api-v1/audit.server";
import { clampLimit, decodeCursor, encodeCursor } from "@/lib/api-v1/cursor";
import { belongsToOrg, memberBelongsToOrg } from "@/lib/api-v1/refs.server";
import { rejectOrgFields, rejectUnknownFields } from "@/lib/api-v1/validate";

const STATUS = ["open", "pending", "snoozed", "resolved", "closed"];
const CHANNELS = ["email", "chat", "sms", "social", "api", "portal", "live_chat", "customer_portal", "whatsapp", "instagram", "messenger", "voice"];
const PRIORITIES = ["low", "normal", "high", "urgent"];
const AI_MODES = ["human_only", "copilot", "ai_first", "fully_automated"];

const ALLOWED_CREATE = ["customer_id", "channel", "subject", "priority", "assigned_team_id", "assigned_user_id", "ai_mode"] as const;

function isUuid(v: unknown): v is string { return typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v); }

export const Route = createFileRoute("/api/v1/conversations")({
  server: {
    handlers: {
      GET: withApi({ scope: "conversations:read", bucket: "read", endpoint: "GET /conversations", method: "GET" }, async (ctx) => {
        const p = ctx.url.searchParams;
        const limit = clampLimit(p.get("limit"));
        const cursor = decodeCursor(p.get("cursor"));
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        let q = supabaseAdmin.from("conversations").select("*")
          .eq("organization_id", ctx.auth.organizationId)
          .order("created_at", { ascending: false }).order("id", { ascending: false })
          .limit(limit + 1);
        if (cursor) q = q.or(`created_at.lt.${cursor.t},and(created_at.eq.${cursor.t},id.lt.${cursor.i})`);
        const status = p.get("status");
        if (status) { if (!STATUS.includes(status)) return apiError(400, "invalid_request", "Invalid status filter"); q = q.eq("status", status as any); }
        const ch = p.get("channel");
        if (ch) { if (!CHANNELS.includes(ch)) return apiError(400, "invalid_request", "Invalid channel filter"); q = q.eq("channel", ch as any); }
        const pr = p.get("priority");
        if (pr) { if (!PRIORITIES.includes(pr)) return apiError(400, "invalid_request", "Invalid priority filter"); q = q.eq("priority", pr as any); }
        for (const [key, col] of [["customer_id", "customer_id"], ["assigned_user_id", "assigned_user_id"], ["assigned_team_id", "assigned_team_id"]] as const) {
          const v = p.get(key);
          if (v) { if (!isUuid(v)) return apiError(400, "invalid_request", `Invalid ${key}`); q = q.eq(col, v); }
        }
        const after = p.get("created_after");
        if (after) { const d = new Date(after); if (isNaN(d.getTime())) return apiError(400, "invalid_request", "Invalid created_after"); q = q.gte("created_at", d.toISOString()); }
        const before = p.get("created_before");
        if (before) { const d = new Date(before); if (isNaN(d.getTime())) return apiError(400, "invalid_request", "Invalid created_before"); q = q.lte("created_at", d.toISOString()); }
        const { data, error } = await q;
        if (error) return apiError(500, "internal_error", "Failed to list conversations");
        const rows = (data ?? []) as any[];
        const hasMore = rows.length > limit;
        const page = rows.slice(0, limit);
        const last = page.at(-1);
        return apiList(page.map(conversationRepr), {
          limit, has_more: hasMore,
          next_cursor: hasMore && last ? encodeCursor({ t: last.created_at, i: last.id }) : null,
        });
      }),

      POST: withApi<Record<string, unknown>>({
        scope: "conversations:write", bucket: "write", endpoint: "POST /conversations", method: "POST", idempotent: true,
        validate: (b) => {
          const body = (b ?? {}) as Record<string, unknown>;
          rejectOrgFields(body);
          rejectUnknownFields(body, ALLOWED_CREATE as unknown as string[]);
          if (!isUuid(body.customer_id)) { const e: any = new Error("`customer_id` is required (UUID)"); e.status = 400; e.code = "validation_failed"; throw e; }
          if (typeof body.channel !== "string" || !CHANNELS.includes(body.channel)) { const e: any = new Error("`channel` is required"); e.status = 400; e.code = "validation_failed"; throw e; }
          if (body.priority != null && !PRIORITIES.includes(body.priority as string)) { const e: any = new Error("Invalid `priority`"); e.status = 400; e.code = "validation_failed"; throw e; }
          if (body.ai_mode != null && !AI_MODES.includes(body.ai_mode as string)) { const e: any = new Error("Invalid `ai_mode`"); e.status = 400; e.code = "validation_failed"; throw e; }
          if (body.subject != null && (typeof body.subject !== "string" || body.subject.length > 500)) { const e: any = new Error("Invalid subject"); e.status = 400; e.code = "validation_failed"; throw e; }
          return body;
        },
      }, async (ctx) => {
        const b = ctx.body;
        if (!(await belongsToOrg("customers", b.customer_id as string, ctx.auth))) {
          return apiError(400, "invalid_request", "customer_id does not belong to your organization");
        }
        if (b.assigned_team_id && !(await belongsToOrg("teams", b.assigned_team_id as string, ctx.auth))) {
          return apiError(400, "invalid_request", "assigned_team_id does not belong to your organization");
        }
        if (b.assigned_user_id && !(await memberBelongsToOrg(b.assigned_user_id as string, ctx.auth))) {
          return apiError(400, "invalid_request", "assigned_user_id is not a member of your organization");
        }
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const insert = {
          organization_id: ctx.auth.organizationId,
          customer_id: b.customer_id,
          channel: b.channel,
          subject: b.subject ?? null,
          priority: b.priority ?? "normal",
          assigned_team_id: b.assigned_team_id ?? null,
          assigned_user_id: b.assigned_user_id ?? null,
          ai_mode: b.ai_mode ?? "human_only",
          ai_paused: b.ai_mode === "human_only" ? true : false,
          status: "open",
        };
        const { data, error } = await supabaseAdmin.from("conversations").insert(insert as any).select("*").maybeSingle();
        if (error || !data) return apiError(500, "internal_error", "Failed to create conversation");
        void auditApi({ auth: ctx.auth, action: "api.conversation.created", entityType: "conversation", entityId: (data as any).id });
        return apiOk(conversationRepr(data), { status: 201 });
      }),
    },
  },
});
