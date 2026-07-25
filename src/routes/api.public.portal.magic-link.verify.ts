// POST /api/public/portal/magic-link/verify  { slug, token }
// Consumes a single-use magic link and issues a session cookie.
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
  buildSessionCookie, clientIp, consumeRate, hashIp, hashToken, json, jsonWithCookie,
  mintToken, sessionMaxAgeSeconds,
} from "@/lib/portal/portal.server";

const BodySchema = z.object({
  slug: z.string().min(1).max(80).regex(/^[a-z0-9-]+$/i),
  token: z.string().min(20).max(200),
});

export const Route = createFileRoute("/api/public/portal/magic-link/verify")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: unknown;
        try { body = await request.json(); } catch { return json({ error: "invalid" }, { status: 400 }); }
        const parsed = BodySchema.safeParse(body);
        if (!parsed.success) return json({ error: "invalid" }, { status: 400 });

        const ipHash = hashIp(clientIp(request)) ?? "anon";
        const guard = await consumeRate(null, `verify:ip:${ipHash}`, "magic_link_verify", 3600, 60);
        if (!guard.allowed) return json({ error: "rate_limited" }, { status: 429 });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: portal } = await supabaseAdmin.rpc("portal_resolve_public", { _slug: parsed.data.slug.toLowerCase() });
        const p = Array.isArray(portal) ? portal[0] : null;
        if (!p || !p.enabled) return json({ error: "invalid" }, { status: 400 });

        const th = hashToken(parsed.data.token);
        const { data: link } = await supabaseAdmin
          .from("portal_sessions")
          .select("id, organization_id, customer_id, expires_at, consumed_at, purpose")
          .eq("token_hash", th)
          .eq("purpose", "magic_link")
          .eq("organization_id", p.organization_id)
          .maybeSingle();

        if (!link) return json({ error: "invalid_or_expired" }, { status: 400 });
        if (link.consumed_at) return json({ error: "invalid_or_expired" }, { status: 400 });
        if (new Date(link.expires_at).getTime() <= Date.now()) return json({ error: "invalid_or_expired" }, { status: 400 });

        // Mark magic link consumed (single-use). A replayed/raced token matches
        // zero rows — .single() then errors, so no session is minted.
        const { data: consumed, error: consumeErr } = await supabaseAdmin
          .from("portal_sessions")
          .update({ consumed_at: new Date().toISOString() } as never)
          .eq("id", link.id)
          .is("consumed_at", null)
          .select("id")
          .single();
        if (consumeErr || !consumed) return json({ error: "invalid_or_expired" }, { status: 400 });

        // Issue new session row
        const sessionToken = mintToken();
        const sessionExpires = new Date(Date.now() + sessionMaxAgeSeconds() * 1000).toISOString();
        const { data: sess, error: sessErr } = await supabaseAdmin
          .from("portal_sessions")
          .insert({
            organization_id: link.organization_id,
            customer_id: link.customer_id,
            token_hash: hashToken(sessionToken),
            purpose: "session",
            expires_at: sessionExpires,
            created_ip_hash: ipHash,
          } as never)
          .select("id")
          .single();
        if (sessErr || !sess) return json({ error: "session_failed" }, { status: 500 });

        // Record login event
        await supabaseAdmin.from("portal_events").insert({
          organization_id: link.organization_id,
          customer_id: link.customer_id,
          event_type: "login",
          metadata: {},
        } as never);

        return jsonWithCookie(
          { ok: true, redirect: `/portal/${parsed.data.slug}/account` },
          buildSessionCookie(sessionToken)
        );
      },
    },
  },
});
