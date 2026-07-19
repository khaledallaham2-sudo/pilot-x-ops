// POST /api/public/portal/ai/ask  { slug, question }
// Public-facing RAG assistant. Uses only PUBLIC+PUBLISHED knowledge articles.
// Available to anonymous visitors when portal_settings.ai_assistant_public=true,
// otherwise requires an authenticated portal session.
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { clientIp, consumeRate, hashIp, json, resolvePortalSession } from "@/lib/portal/portal.server";
import { portalAssistantAsk } from "@/lib/portal/portal-ai.server";

const Schema = z.object({
  slug: z.string().min(1).max(80).regex(/^[a-z0-9-]+$/i),
  question: z.string().trim().min(2).max(2000),
});

export const Route = createFileRoute("/api/public/portal/ai/ask")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let body: unknown;
        try { body = await request.json(); } catch { return json({ error: "invalid" }, { status: 400 }); }
        const parsed = Schema.safeParse(body);
        if (!parsed.success) return json({ error: "invalid" }, { status: 400 });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: portalRows } = await supabaseAdmin.rpc("portal_resolve_public", { _slug: parsed.data.slug.toLowerCase() });
        const p = Array.isArray(portalRows) ? portalRows[0] : null;
        if (!p || !p.enabled || !p.ai_assistant_enabled) return json({ error: "unavailable" }, { status: 404 });

        const session = await resolvePortalSession(request, p.organization_id);
        if (!session && !p.ai_assistant_public) return json({ authenticated: false }, { status: 401 });

        // Rate limit: 20 / hour authenticated, 10 / hour anon
        const ipHash = hashIp(clientIp(request)) ?? "anon";
        const bucketKey = session ? `ai:${session.customerId}` : `ai:anon:${ipHash}`;
        const limit = session ? 20 : 10;
        const guard = await consumeRate(p.organization_id, bucketKey, "ai_ask", 3600, limit);
        if (!guard.allowed) return json({ error: "rate_limited" }, { status: 429 });

        const result = await portalAssistantAsk({
          organizationId: p.organization_id,
          customerId: session?.customerId ?? null,
          question: parsed.data.question,
        });
        return json(result);
      },
    },
  },
});
