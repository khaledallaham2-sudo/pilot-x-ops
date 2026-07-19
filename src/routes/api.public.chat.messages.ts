// GET  /api/public/chat/messages?token=...&since=ISO  → list visible messages
// POST /api/public/chat/messages  { token, body }     → visitor sends a message
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { WIDGET_CORS_HEADERS, jsonCors, verifyWidgetToken } from "@/lib/chat/widget.server";

const PostSchema = z.object({
  token: z.string().min(20).max(4096),
  body: z.string().min(1).max(4000),
});

// Simple in-memory rate limiter (per visitor token) — 10 msgs / 30s.
const RATE: Map<string, number[]> = new Map();
function rateLimit(key: string, max = 10, windowMs = 30_000): boolean {
  const now = Date.now();
  const arr = (RATE.get(key) ?? []).filter((t) => now - t < windowMs);
  if (arr.length >= max) { RATE.set(key, arr); return false; }
  arr.push(now); RATE.set(key, arr); return true;
}

export const Route = createFileRoute("/api/public/chat/messages")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: WIDGET_CORS_HEADERS }),

      GET: async ({ request }) => {
        const url = new URL(request.url);
        const token = url.searchParams.get("token");
        const since = url.searchParams.get("since");
        const payload = verifyWidgetToken(token);
        if (!payload) return jsonCors({ error: "Invalid token" }, { status: 401 });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        let q = supabaseAdmin
          .from("messages")
          .select("id, kind, body, author_name, created_at")
          .eq("conversation_id", payload.c)
          .eq("organization_id", payload.o)
          .eq("is_internal", false)
          .in("kind", ["customer", "ai", "agent", "system"])
          .order("created_at", { ascending: true })
          .limit(200);
        if (since) q = q.gt("created_at", since);
        const { data, error } = await q;
        if (error) return jsonCors({ error: "Fetch failed" }, { status: 500 });

        const { data: conv } = await supabaseAdmin
          .from("conversations").select("status, ai_mode, ai_paused").eq("id", payload.c).maybeSingle();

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

        const payload = verifyWidgetToken(parsed.data.token);
        if (!payload) return jsonCors({ error: "Invalid token" }, { status: 401 });
        if (!rateLimit(payload.v)) return jsonCors({ error: "Rate limited" }, { status: 429 });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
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

        // Best-effort AI response (does nothing if channel is human-only or agent paused)
        try {
          const { respondToVisitorMessage } = await import("@/lib/chat/widget-ai.server");
          await respondToVisitorMessage({
            conversationId: payload.c,
            organizationId: payload.o,
            customerMessage: parsed.data.body,
          });
        } catch (e) {
          console.error("[widget] AI response failed", e);
        }

        return jsonCors({ ok: true, id: msg.id, at: msg.created_at });
      },
    },
  },
});
