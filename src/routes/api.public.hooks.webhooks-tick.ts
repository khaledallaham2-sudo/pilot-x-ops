// Public path but authenticated: the worker tick endpoint runs the outbox
// fanout + delivery worker. Callers MUST present a shared secret stored in
// public.internal_secrets (service-role only). The secret is generated
// inside the database during migration; pg_cron reads it via the same table.
//
// This file is client-reachable, so the server-only admin client is loaded
// via dynamic import inside the handler.
import { createFileRoute } from "@tanstack/react-router";
import { timingSafeEqual } from "node:crypto";

const MAX_BATCH = 50;

function extractBearer(req: Request): string | null {
  const auth = req.headers.get("authorization") ?? req.headers.get("Authorization");
  if (auth) {
    const m = auth.match(/^Bearer\s+(.+)$/i);
    if (m) return m[1].trim();
  }
  const alt = req.headers.get("x-opspilot-worker-secret");
  return alt ? alt.trim() : null;
}

function safeEq(a: string, b: string): boolean {
  const A = Buffer.from(a);
  const B = Buffer.from(b);
  if (A.length !== B.length) return false;
  return timingSafeEqual(A, B);
}

export const Route = createFileRoute("/api/public/hooks/webhooks-tick")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // 1. Extract credential from header ONLY (never query string).
        const provided = extractBearer(request);
        if (!provided) {
          return new Response(JSON.stringify({ error: "unauthorized" }), {
            status: 401,
            headers: { "content-type": "application/json", "www-authenticate": "Bearer" },
          });
        }

        // 2. Load expected worker secret from DB (service-role only).
        //    Dynamic import keeps client.server out of the client graph.
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: secretRow, error: secretErr } = await supabaseAdmin
          .from("internal_secrets")
          .select("value")
          .eq("name", "webhook_worker_secret")
          .maybeSingle();

        if (secretErr || !secretRow?.value) {
          // Missing shared secret: fail closed. Do NOT perform any work.
          return new Response(JSON.stringify({ error: "server misconfigured" }), {
            status: 503,
            headers: { "content-type": "application/json" },
          });
        }

        if (!safeEq(provided, secretRow.value)) {
          return new Response(JSON.stringify({ error: "unauthorized" }), {
            status: 401,
            headers: { "content-type": "application/json", "www-authenticate": "Bearer" },
          });
        }

        // 3. Authorised — run the worker.
        const { fanoutOutboxBatch, processDeliveryBatch } = await import(
          "@/lib/webhooks/dispatcher.server"
        );

        try {
          const fan = await fanoutOutboxBatch(MAX_BATCH);
          const proc = await processDeliveryBatch(MAX_BATCH);
          return new Response(
            JSON.stringify({ ok: true, fanout: fan, delivery: proc }),
            { headers: { "content-type": "application/json" } },
          );
        } catch (err) {
          // Do not echo PostgREST/DB internals to the caller; log detail only.
          console.error("[webhooks-tick] worker error", err instanceof Error ? err.message : err);
          return new Response(JSON.stringify({ error: "worker error" }), {
            status: 500,
            headers: { "content-type": "application/json" },
          });
        }
      },
    },
  },
});
