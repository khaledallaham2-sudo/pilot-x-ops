
-- ============================================================
-- Phase 5 Stage B — Hardening pass
-- ============================================================

-- 1. Service-role-only shared-secret table for the webhook worker.
CREATE TABLE IF NOT EXISTS public.internal_secrets (
  name        TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  rotated_at  TIMESTAMPTZ
);
-- No grants to anon/authenticated on purpose. Only service_role bypasses RLS.
GRANT ALL ON public.internal_secrets TO service_role;
ALTER TABLE public.internal_secrets ENABLE ROW LEVEL SECURITY;
-- Deliberately NO policies: not even authenticated org members may read.

INSERT INTO public.internal_secrets (name, value)
SELECT 'webhook_worker_secret', encode(gen_random_bytes(32), 'hex')
WHERE NOT EXISTS (
  SELECT 1 FROM public.internal_secrets WHERE name = 'webhook_worker_secret'
);

-- 2. Lease-based crash recovery for webhook_deliveries.
ALTER TABLE public.webhook_deliveries
  ADD COLUMN IF NOT EXISTS claim_expires_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS webhook_deliveries_stale_claim_idx
  ON public.webhook_deliveries(status, claim_expires_at)
  WHERE status = 'in_progress';

-- Reissue claim with lease + stale-claim reclaim.
CREATE OR REPLACE FUNCTION public.webhook_deliveries_claim(_limit INT DEFAULT 25)
RETURNS SETOF public.webhook_deliveries
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- Release stuck claims from crashed workers.
  UPDATE public.webhook_deliveries
     SET status = 'pending',
         claim_expires_at = NULL,
         updated_at = now()
   WHERE status = 'in_progress'
     AND claim_expires_at IS NOT NULL
     AND claim_expires_at < now();

  RETURN QUERY
  WITH picked AS (
    SELECT id FROM public.webhook_deliveries
     WHERE status IN ('pending','failed')
       AND next_attempt_at <= now()
       AND attempt_count < max_attempts
     ORDER BY next_attempt_at ASC
     FOR UPDATE SKIP LOCKED
     LIMIT _limit
  )
  UPDATE public.webhook_deliveries d
     SET status = 'in_progress',
         attempt_count = d.attempt_count + 1,
         last_attempt_at = now(),
         claim_expires_at = now() + interval '5 minutes',
         updated_at = now()
    FROM picked
   WHERE d.id = picked.id
   RETURNING d.*;
END $$;
REVOKE ALL ON FUNCTION public.webhook_deliveries_claim(INT) FROM PUBLIC, anon, authenticated;

-- Manual stale-lease recovery (admin visibility/cron fallback).
CREATE OR REPLACE FUNCTION public.webhook_deliveries_recover_stale(_older_than_seconds INT DEFAULT 300)
RETURNS INT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _n INT;
BEGIN
  WITH upd AS (
    UPDATE public.webhook_deliveries
       SET status = 'pending', claim_expires_at = NULL, updated_at = now()
     WHERE status = 'in_progress'
       AND (
         (claim_expires_at IS NOT NULL AND claim_expires_at < now())
         OR (claim_expires_at IS NULL AND last_attempt_at < now() - make_interval(secs => _older_than_seconds))
       )
     RETURNING 1
  )
  SELECT count(*) INTO _n FROM upd;
  RETURN _n;
END $$;
REVOKE ALL ON FUNCTION public.webhook_deliveries_recover_stale(INT) FROM PUBLIC, anon, authenticated;

-- 3. Lease-based crash recovery for event_outbox.
ALTER TABLE public.event_outbox
  ADD COLUMN IF NOT EXISTS claim_expires_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION public.event_outbox_claim(_limit INT DEFAULT 25)
RETURNS SETOF public.event_outbox
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- Release stuck outbox claims from crashed workers.
  UPDATE public.event_outbox
     SET status = 'pending', claim_expires_at = NULL
   WHERE status = 'processing'
     AND claim_expires_at IS NOT NULL
     AND claim_expires_at < now();

  RETURN QUERY
  WITH picked AS (
    SELECT id FROM public.event_outbox
    WHERE status IN ('pending','failed')
      AND next_attempt_at <= now()
      AND attempt_count < 10
    ORDER BY next_attempt_at ASC
    FOR UPDATE SKIP LOCKED
    LIMIT _limit
  )
  UPDATE public.event_outbox e
     SET status = 'processing',
         attempt_count = attempt_count + 1,
         claim_expires_at = now() + interval '5 minutes'
    FROM picked
   WHERE e.id = picked.id
  RETURNING e.*;
END $$;
REVOKE ALL ON FUNCTION public.event_outbox_claim(INT) FROM PUBLIC, anon, authenticated;

-- 4. Track KEK version alongside encrypted secrets so a future
--    WEBHOOK_SECRET_ENCRYPTION_KEY rotation can migrate rows in place.
ALTER TABLE public.webhook_endpoint_secrets
  ADD COLUMN IF NOT EXISTS key_version INT NOT NULL DEFAULT 1;
