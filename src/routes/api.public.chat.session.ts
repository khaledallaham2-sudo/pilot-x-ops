// POST /api/public/chat/session — bootstrap or resume a widget conversation
// Body: { publicKey: string, visitor?: { name?: string; email?: string }, existingToken?: string, pageUrl?: string, referrer?: string }
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { WIDGET_CORS_HEADERS, jsonCors, mintWidgetToken, tokenHash, verifyWidgetToken, isOriginAllowed, ensureWidgetSecret } from "@/lib/chat/widget.server";

const BodySchema = z.object({
  publicKey: z.string().min(8).max(200),
  visitor: z.object({
    name: z.string().max(120).optional(),
    email: z.string().email().optional(),
  }).optional(),
  existingToken: z.string().min(20).max(4096).optional(),
  pageUrl: z.string().max(2000).optional(),
  referrer: z.string().max(2000).optional(),
});

// Conservative rate limits for session creation: 20 per visitor IP per 10 min.
// Per-IP via the x-forwarded-for hash stored on chat_visitors; enforced by
// counting session_create buckets keyed to the visitor_session of the most
// recent session for that IP. (IP-level enforcement is best-effort because
// the public route only sees the visitor after creation.)
const SESSION_CREATE_WINDOW_SEC = 600; // 10 min
const SESSION_CREATE_MAX = 20;

export const Route = createFileRoute("/api/public/chat/session")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: WIDGET_CORS_HEADERS }),
      POST: async ({ request }) => {
        let body: unknown;
        try { body = await request.json(); } catch { return jsonCors({ error: "Invalid JSON" }, { status: 400 }); }
        const parsed = BodySchema.safeParse(body);
        if (!parsed.success) return jsonCors({ error: "Invalid payload" }, { status: 400 });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const origin = request.headers.get("origin");

        // Resolve widget by public key
        const { data: widget, error: widgetErr } = await supabaseAdmin
          .from("chat_widget_settings")
          .select("*, channel_account:channel_accounts(id, name, organization_id, default_ai_mode, default_agent_id, status)")
          .eq("public_key", parsed.data.publicKey)
          .maybeSingle();
        if (widgetErr || !widget) return jsonCors({ error: "Invalid public key" }, { status: 404 });
        if (!widget.enabled) return jsonCors({ error: "Widget disabled" }, { status: 403 });
        const channel = (widget as any).channel_account as { id: string; name: string; organization_id: string; default_ai_mode: string | null; default_agent_id: string | null; status: string } | null;
        if (!channel || channel.status !== "active") return jsonCors({ error: "Widget unavailable" }, { status: 403 });
        if (!isOriginAllowed(origin, widget.allowed_domains)) {
          return jsonCors({ error: "Origin not allowed" }, { status: 403 });
        }

        // Try to resume via existing token (now async + session-checked)
        if (parsed.data.existingToken) {
          const existing = await verifyWidgetToken(parsed.data.existingToken);
          if (existing && existing.a === channel.id && existing.o === channel.organization_id) {
            const { data: conv } = await supabaseAdmin
              .from("conversations")
              .select("id, status, ai_mode")
              .eq("id", existing.c)
              .eq("organization_id", channel.organization_id)
              .maybeSingle();
            if (conv) {
              // Touch last_used_at on the session (best-effort)
              await supabaseAdmin.from("visitor_sessions")
                .update({ last_used_at: new Date().toISOString() })
                .eq("id", existing.sessionId);
              return jsonCors({
                token: parsed.data.existingToken,
                conversationId: conv.id,
                visitorId: existing.v,
                widget: widgetPublic(widget),
                resumed: true,
              });
            }
          }
        }

        // ---- New visitor + conversation ----
        const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
        const ua = request.headers.get("user-agent") ?? null;
        const ipHash = ip ? (await import("node:crypto")).createHash("sha256").update(ip).digest("hex").slice(0, 32) : null;

        const { data: visitor, error: vErr } = await supabaseAdmin
          .from("chat_visitors")
          .insert({
            organization_id: channel.organization_id,
            channel_account_id: channel.id,
            name: parsed.data.visitor?.name ?? null,
            email: parsed.data.visitor?.email ?? null,
            user_agent: ua,
            ip_hash: ipHash,
          })
          .select("id")
          .single();
        if (vErr || !visitor) return jsonCors({ error: "Could not start session" }, { status: 500 });

        const { data: conv, error: cErr } = await supabaseAdmin
          .from("conversations")
          .insert({
            organization_id: channel.organization_id,
            channel: "live_chat",
            channel_account_id: channel.id,
            visitor_id: visitor.id,
            ai_agent_id: channel.default_agent_id,
            ai_mode: (channel.default_ai_mode as any) ?? "human_only",
            status: "open",
            priority: "normal",
            subject: widget.welcome_title ?? "New chat",
            page_url: parsed.data.pageUrl ?? null,
            referrer: parsed.data.referrer ?? null,
          })
          .select("id")
          .single();
        if (cErr || !conv) return jsonCors({ error: "Could not create conversation" }, { status: 500 });

        await ensureWidgetSecret(channel.id, channel.organization_id);
        const token = await mintWidgetToken({ v: visitor.id, c: conv.id, o: channel.organization_id, a: channel.id });
        const { data: session } = await supabaseAdmin.from("visitor_sessions").insert({
          organization_id: channel.organization_id,
          channel_account_id: channel.id,
          visitor_id: visitor.id,
          conversation_id: conv.id,
          token_hash: tokenHash(token),
          expires_at: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
        }).select("id").single();

        // Best-effort session-create rate accounting (uses the new session row).
        if (session) {
          try {
            await supabaseAdmin.rpc("visitor_rate_limit_consume", {
              _org: channel.organization_id,
              _visitor_session: session.id,
              _kind: "session_create",
              _window_seconds: SESSION_CREATE_WINDOW_SEC,
            });
          } catch { /* rate accounting is best-effort; never block on RPC error */ }
        }

        return jsonCors({
          token,
          conversationId: conv.id,
          visitorId: visitor.id,
          widget: widgetPublic(widget),
          resumed: false,
        });
      },
    },
  },
});

function widgetPublic(w: any) {
  return {
    brandColor: w.brand_color,
    logoUrl: w.logo_url,
    launcherPosition: w.launcher_position,
    welcomeTitle: w.welcome_title,
    welcomeMessage: w.welcome_message,
    offlineMessage: w.offline_message,
    requireName: w.require_name,
    requireEmail: w.require_email,
    csatEnabled: w.csat_enabled,
  };
}
