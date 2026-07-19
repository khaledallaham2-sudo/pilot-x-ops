// Public endpoint that runs the outbox-fanout + delivery worker. Intended to
// be invoked by pg_cron on a short schedule. Authenticated via a shared
// header token to prevent random callers from wasting worker cycles (the
// endpoint is idempotent and safe to invoke by anyone, but rate-limit
// exposure is not desirable).
import { createFileRoute } from "@tanstack/react-router";

const MAX_BATCH = 50;

export const Route = createFileRoute("/api/public/hooks/webhooks-tick")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // Require Supabase anon key as a soft gate (matches project cron
        // convention documented in schedule-jobs-modern).
        const apikey = request.headers.get("apikey") ?? request.headers.get("x-api-key") ?? "";
        const expected =
          process.env.SUPABASE_PUBLISHABLE_KEY ||
          process.env.SUPABASE_ANON_KEY ||
          "";
        if (!apikey || !expected || apikey !== expected) {
          return new Response(JSON.stringify({ error: "unauthorized" }), {
            status: 401,
            headers: { "content-type": "application/json" },
          });
        }

        const { fanoutOutboxBatch, processDeliveryBatch } = await import(
          "@/lib/webhooks/dispatcher.server"
        );

        try {
          const fan = await fanoutOutboxBatch(MAX_BATCH);
          const proc = await processDeliveryBatch(MAX_BATCH);
          return new Response(JSON.stringify({ ok: true, fanout: fan, delivery: proc }), {
            headers: { "content-type": "application/json" },
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : "worker error";
          return new Response(JSON.stringify({ error: msg }), {
            status: 500,
            headers: { "content-type": "application/json" },
          });
        }
      },
    },
  },
});
