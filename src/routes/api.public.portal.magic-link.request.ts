// POST /api/public/portal/magic-link/request
// Body: { slug: string, email: string, redirect?: string }
// Always returns a generic success response to prevent account-enumeration.
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
  clientIp, consumeRate, hashIp, hashToken, json, magicLinkTtlSeconds,
  mintToken, sendMagicLinkEmail,
} from "@/lib/portal/portal.server";
import { escapePostgrestLikeValue } from "@/lib/postgrest-escape";

const BodySchema = z.object({
  slug: z.string().min(1).max(80).regex(/^[a-z0-9-]+$/i),
  email: z.string().email().max(254),
  redirect: z.string().max(500).optional(),
});

// Generic reply — MUST NOT vary with email existence, org existence, or errors.
const GENERIC = { ok: true, message: "If an account exists for this email, we've sent you a secure sign-in link." };

export const Route = createFileRoute("/api/public/portal/magic-link/request")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: unknown;
        try { body = await request.json(); } catch { return json(GENERIC); }
        const parsed = BodySchema.safeParse(body);
        if (!parsed.success) return json(GENERIC);
        const slug = parsed.data.slug.toLowerCase();
        const emailNorm = parsed.data.email.trim().toLowerCase();

        // Rate limits (fail-open on infra error inside consumeRate)
        const ipHash = hashIp(clientIp(request)) ?? "anon";
        const perIp = await consumeRate(null, `req:ip:${ipHash}`, "magic_link_request", 3600, 20);
        if (!perIp.allowed) return json(GENERIC);
        // Per email+slug: max 5 per 15 min to prevent inbox bombing
        const perEmail = await consumeRate(null, `req:email:${slug}:${emailNorm}`, "magic_link_request", 15 * 60, 5);
        if (!perEmail.allowed) return json(GENERIC);

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

        // Resolve org + portal settings via the SECURITY DEFINER RPC (safe fields only).
        const { data: resolved } = await supabaseAdmin.rpc("portal_resolve_public", { _slug: slug });
        const portal = Array.isArray(resolved) ? resolved[0] : null;
        if (!portal || !portal.enabled) return json(GENERIC);

        // Look up a customer with this email in this org (case-insensitive).
        // Escape LIKE wildcards so '_' / '%' in the address can't act as a pattern.
        const { data: customer } = await supabaseAdmin
          .from("customers")
          .select("id, email, full_name")
          .eq("organization_id", portal.organization_id)
          .ilike("email", escapePostgrestLikeValue(emailNorm))
          .limit(1)
          .maybeSingle();

        if (customer) {
          const token = mintToken();
          const ttl = magicLinkTtlSeconds();
          const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();
          const { error: insertErr } = await supabaseAdmin
            .from("portal_sessions")
            .insert({
              organization_id: portal.organization_id,
              customer_id: customer.id,
              token_hash: hashToken(token),
              purpose: "magic_link",
              expires_at: expiresAt,
              created_ip_hash: ipHash,
            } as never);
          if (!insertErr) {
            const origin = new URL(request.url).origin;
            const redirectPath = parsed.data.redirect && parsed.data.redirect.startsWith("/portal/")
              ? parsed.data.redirect
              : `/portal/${slug}/account`;
            const verifyUrl = `${origin}/portal/${slug}/verify?token=${encodeURIComponent(token)}&next=${encodeURIComponent(redirectPath)}`;
            // Fire-and-forget: never surface send errors to the client.
            await sendMagicLinkEmail({
              toEmail: customer.email ?? emailNorm,
              portalName: portal.portal_name || portal.organization_name,
              brandColor: portal.brand_color,
              supportEmail: portal.support_email_display,
              verifyUrl,
              expiresInMinutes: Math.round(ttl / 60),
              orgId: portal.organization_id,
            }).catch(() => {});
          }
        }
        // Uniform latency isn't strictly guaranteed but the response shape is.
        return json(GENERIC);
      },
    },
  },
});
