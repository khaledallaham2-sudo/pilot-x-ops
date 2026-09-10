// GET  /api/public/chat/messages?since=ISO with X-Widget-Token → visible messages
// POST /api/public/chat/messages  { token, body }     → visitor sends a message
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { WIDGET_CORS_HEADERS, jsonCors, verifyWidgetToken } from "@/lib/chat/widget.server";

const PostSchema = z.object({
  token: z.string().min(20).max(4096),
  body: z.string().min(1).max(4000),
});

// Rolling-window caps. Enforced atomically via visitor_rate_limit_consume RPC.
const MSG_WINDOW_SEC = 30;
const MSG_MAX = 10; // 10 visitor messages per 30s
const AI_WINDOW_SEC = 3600; // 1h
const AI_MAX = 60; // 60 AI-triggering messages per visitor per hour

export const Route = createFileRoute("/api/public/chat/messages")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: WIDGET_CORS_HEADERS }),

      GET: async ({ request }) => {
        const url = new URL(request.url);
        const token = request.headers.get("x-widget-token");
        const since = url.searchParams.get("since");
        const payload = await verifyWidgetToken(token);
        if (!payload) return jsonCors({ error: "Invalid token" }, { status: 401 });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        let q = supabaseAdmin
          .from("messages")
          .select("id, kind, body, author_name, created_at")
          .eq("conversation_id", payload.c)
          .eq("organization_id", payload.o)
          .eq("is_internal", false)
          .in("kind", ["customer", "ai", "agent"])
          .order("created_at", { ascending: true })
          .limit(200);
        if (since) q = q.gt("created_at", since);
        const { data, error } = await q;
        if (error) return jsonCors({ error: "Fetch failed" }, { status: 500 });

        const { data: conv } = await supabaseAdmin
          .from("conversations").select("status, ai_mode, ai_paused").eq("id", payload.c).maybeSingle();

        // Touch session last_used_at (best-effort)
        try {
          await supabaseAdmin.from("visitor_sessions")
            .update({ last_used_at: new Date().toISOString() })
            .eq("id", payload.sessionId);
        } catch { /* noop */ }

        return jsonCors({
          messages: (data ?? []).map((m) => ({
            id: m.id,
            role: m.kind === "customer" ? "visitor" : m.kind === "ai" ? "ai" : m.kind === "agent" ? "agent" : "system",
            body: m.body,
            author: m.author_name,
            at: m.created_at,
          })),
          conversation: conv ? { status: conv.status, aiMode: conv.ai_mode, aiPaused: conv.ai_paused } : null,
        });
      },

      POST: async ({ request }) => {
        let body: unknown;
        try { body = await request.json(); } catch { return jsonCors({ error: "Invalid JSON" }, { status: 400 }); }
        const parsed = PostSchema.safeParse(body);
        if (!parsed.success) return jsonCors({ error: "Invalid payload" }, { status: 400 });

        const payload = await verifyWidgetToken(parsed.data.token);
        if (!payload) return jsonCors({ error: "Invalid token" }, { status: 401 });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

        // ---- DB-backed rolling-window rate limit (atomic) ----
        let rateCount: number | null = null;
        try {
          const { data, error: rlErr } = await supabaseAdmin.rpc("visitor_rate_limit_consume", {
            _org: payload.o,
            _visitor_session: payload.sessionId,
            _kind: "visitor_message",
            _window_seconds: MSG_WINDOW_SEC,
          });
          if (rlErr) {
            // If the RPC fails (e.g. session row missing), fail safe — deny.
            return jsonCors({ error: "Rate limit unavailable" }, { status: 503 });
          }
          rateCount = data as number;
        } catch {
          return jsonCors({ error: "Rate limit unavailable" }, { status: 503 });
        }
        if (rateCount === null || rateCount > MSG_MAX) {
          return jsonCors({ error: "Rate limited" }, { status: 429 });
        }

        const { data: visitor } = await supabaseAdmin
          .from("chat_visitors").select("name, email").eq("id", payload.v).maybeSingle();

        const { data: msg, error: mErr } = await supabaseAdmin
          .from("messages")
          .insert({
            conversation_id: payload.c,
            organization_id: payload.o,
            kind: "customer",
            body: parsed.data.body,
            is_internal: false,
            author_name: visitor?.name ?? "Visitor",
            delivery_status: "delivered",
          })
          .select("id, created_at")
          .single();
        if (mErr || !msg) return jsonCors({ error: "Send failed" }, { status: 500 });

        await supabaseAdmin.from("conversations").update({
          last_message_at: new Date().toISOString(),
          last_message_preview: parsed.data.body.slice(0, 200),
          is_unread: true,
        }).eq("id", payload.c);

        await supabaseAdmin.from("chat_visitors")
          .update({ last_seen_at: new Date().toISOString() })
          .eq("id", payload.v);

        // ---- AI trigger guard: per-hour cap + idempotency lock ----
        try {
          // Per-hour AI-trigger cap (atomic, per visitor session)
          const { data: aiCount, error: aiRateError } = await supabaseAdmin.rpc("visitor_rate_limit_consume", {
            _org: payload.o,
            _visitor_session: payload.sessionId,
            _kind: "ai_trigger",
            _window_seconds: AI_WINDOW_SEC,
          });
          if (aiRateError || typeof aiCount !== "number" || !Number.isSafeInteger(aiCount) || aiCount < 1 || aiCount > AI_MAX) {
            // Soft-skip AI: the message is still delivered, but no AI reply.
            return jsonCors({ ok: true, id: msg.id, at: msg.created_at, aiSkipped: "ai_rate_cap" });
          }
        } catch {
          return jsonCors({ ok: true, id: msg.id, at: msg.created_at, aiSkipped: "ai_rate_cap" });
        }

        // Best-effort AI response (does nothing if channel is human-only, agent paused,
        // conversation closed, or AI already responded to this message).
        try {
          const { respondToVisitorMessage } = await import("@/lib/chat/widget-ai.server");
          await respondToVisitorMessage({
            conversationId: payload.c,
            organizationId: payload.o,
            customerMessage: parsed.data.body,
            sourceMessageId: msg.id, // idempotency key
          });
        } catch (e) {
          console.error("[widget] AI response failed", e);
        }

        return jsonCors({ ok: true, id: msg.id, at: msg.created_at });
      },
    },
  },
});
