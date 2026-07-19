import { createFileRoute } from "@tanstack/react-router";
import { withApi } from "@/lib/api-v1/handler.server";
import { apiList, apiOk, apiError, apiNotFound } from "@/lib/api-v1/envelope.server";
import { messageRepr } from "@/lib/api-v1/repr";
import { auditApi } from "@/lib/api-v1/audit.server";
import { clampLimit, decodeCursor, encodeCursor } from "@/lib/api-v1/cursor";
import { rejectOrgFields, rejectUnknownFields } from "@/lib/api-v1/validate";

// External API integrations MAY NOT impersonate customers, human agents, or
// AI. The only accepted `kind` on this endpoint is `system`, meaning the
// message is authored by an external integration acting on the caller's
// behalf. Customer replies arrive through channel webhooks; AI messages
// come from POST /ai/agents/:id/invoke. Internal notes have their own
// dedicated endpoint that always writes is_internal=true.
const ALLOWED_KINDS = ["system"] as const;
type AllowedKind = (typeof ALLOWED_KINDS)[number];
const ALLOWED = ["body", "author_name"] as const;

// SIDE-EFFECT SEMANTICS
// This endpoint ONLY records a message row and updates conversation
// metadata (via existing DB triggers). It does NOT dispatch the message
// to email, live-chat, or any external channel. Outbound delivery for
// email/chat happens through their dedicated send paths and is not
// triggered by an API insert. Sending an external reply from an
// integration is intentionally out of scope for Stage D.

async function loadConv(id: string, orgId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin.from("conversations")
    .select("id, organization_id, ai_mode, ai_paused")
    .eq("id", id).maybeSingle();
  if (!data || (data as any).organization_id !== orgId) return null;
  return data;
}

export const Route = createFileRoute("/api/v1/conversations/$id/messages")({
  server: {
    handlers: {
      GET: withApi({ scope: "messages:read", bucket: "read", endpoint: "GET /conversations/:id/messages", method: "GET" }, async (ctx) => {
        const conv = await loadConv(ctx.params.id, ctx.auth.organizationId);
        if (!conv) return apiNotFound();
        const limit = clampLimit(ctx.url.searchParams.get("limit"));
        const cursor = decodeCursor(ctx.url.searchParams.get("cursor"));
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        let q = supabaseAdmin.from("messages")
          .select("id, conversation_id, kind, body, is_internal, author_name, delivery_status, created_at")
          .eq("conversation_id", ctx.params.id).eq("is_internal", false)
          .order("created_at", { ascending: false }).order("id", { ascending: false })
          .limit(limit + 1);
        if (cursor) q = q.or(`created_at.lt.${cursor.t},and(created_at.eq.${cursor.t},id.lt.${cursor.i})`);
        const { data, error } = await q;
        if (error) return apiError(500, "internal_error", "Failed to list messages");
        const rows = (data ?? []) as any[];
        const hasMore = rows.length > limit;
        const page = rows.slice(0, limit);
        const last = page.at(-1);
        return apiList(page.map(messageRepr), {
          limit, has_more: hasMore,
          next_cursor: hasMore && last ? encodeCursor({ t: last.created_at, i: last.id }) : null,
        });
      }),

      POST: withApi<Record<string, unknown>>({
        scope: "messages:write", bucket: "write", endpoint: "POST /conversations/:id/messages", method: "POST",
        idempotent: true, maxBodyBytes: 128 * 1024,
        validate: (b) => {
          const body = (b ?? {}) as Record<string, unknown>;
          rejectOrgFields(body);
          rejectUnknownFields(body, ALLOWED as unknown as string[]);
          if (typeof body.body !== "string" || body.body.trim().length === 0 || body.body.length > 32_000) {
            const e: any = new Error("`body` is required (1-32000 chars)"); e.status = 400; e.code = "validation_failed"; throw e;
          }
          // Author kind is tightly whitelisted. External integrations MUST
          // NOT impersonate a specific human user — we never accept
          // author_user_id from external callers.
          const kind = (body.kind ?? "system") as string;
          if (!ALLOWED_KINDS.includes(kind as AllowedKind)) {
            const e: any = new Error("`kind` must be one of: customer, ai, system"); e.status = 400; e.code = "validation_failed"; throw e;
          }
          if (body.author_name != null && (typeof body.author_name !== "string" || body.author_name.length > 200)) {
            const e: any = new Error("Invalid author_name"); e.status = 400; e.code = "validation_failed"; throw e;
          }
          body.kind = kind;
          return body;
        },
      }, async (ctx) => {
        const conv = await loadConv(ctx.params.id, ctx.auth.organizationId);
        if (!conv) return apiNotFound();
        const kind = ctx.body.kind as AllowedKind;
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data, error } = await supabaseAdmin.from("messages").insert({
          conversation_id: ctx.params.id,
          organization_id: ctx.auth.organizationId,
          kind,
          body: ctx.body.body,
          author_name: ctx.body.author_name ?? `API (${ctx.auth.keyPrefix})`,
          author_user_id: null,
          is_internal: false,
        } as any).select("*").maybeSingle();
        if (error || !data) return apiError(500, "internal_error", "Failed to record message");
        void auditApi({
          auth: ctx.auth,
          action: `api.message.${kind}_created`,
          entityType: "message",
          entityId: (data as any).id,
          metadata: { conversation_id: ctx.params.id, kind },
        });
        return apiOk(messageRepr(data), { status: 201 });
      }),
    },
  },
});
