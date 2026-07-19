
-- 1. Extend enum and automations table
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_enum WHERE enumlabel='archived' AND enumtypid='automation_status'::regtype) THEN
    ALTER TYPE public.automation_status ADD VALUE 'archived';
  END IF;
END $$;

ALTER TABLE public.automations
  ADD COLUMN IF NOT EXISTS trigger_type TEXT,
  ADD COLUMN IF NOT EXISTS trigger_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS conditions JSONB NOT NULL DEFAULT '{"match":"all","rules":[]}'::jsonb,
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS last_run_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS run_count INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_automations_org_trigger_active
  ON public.automations (organization_id, trigger_type) WHERE status = 'active';

-- 2. automation_runs
CREATE TABLE IF NOT EXISTS public.automation_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  automation_id UUID NOT NULL REFERENCES public.automations(id) ON DELETE CASCADE,
  source_event_id UUID,
  trigger_type TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','running','succeeded','partially_failed','failed','skipped')),
  chain_depth INTEGER NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  error_summary TEXT,
  skipped_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_automation_runs_auto_event
  ON public.automation_runs (automation_id, source_event_id)
  WHERE source_event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_automation_runs_org_created
  ON public.automation_runs (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_automation_runs_automation_created
  ON public.automation_runs (automation_id, created_at DESC);

GRANT SELECT ON public.automation_runs TO authenticated;
GRANT ALL ON public.automation_runs TO service_role;
ALTER TABLE public.automation_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "members read automation_runs" ON public.automation_runs
  FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id, auth.uid()));

-- 3. automation_run_steps
CREATE TABLE IF NOT EXISTS public.automation_run_steps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  automation_run_id UUID NOT NULL REFERENCES public.automation_runs(id) ON DELETE CASCADE,
  step_index INTEGER NOT NULL,
  step_type TEXT NOT NULL,
  step_name TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending','running','succeeded','failed','skipped')),
  input_summary JSONB,
  output_summary JSONB,
  error_summary TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_automation_run_steps_run
  ON public.automation_run_steps (automation_run_id, step_index);

GRANT SELECT ON public.automation_run_steps TO authenticated;
GRANT ALL ON public.automation_run_steps TO service_role;
ALTER TABLE public.automation_run_steps ENABLE ROW LEVEL SECURITY;
CREATE POLICY "members read automation_run_steps" ON public.automation_run_steps
  FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id, auth.uid()));

-- 4. Restrict write access on automations to owner/admin/manager.
DROP POLICY IF EXISTS "members read automations" ON public.automations;
DROP POLICY IF EXISTS "managers manage automations" ON public.automations;
CREATE POLICY "members read automations" ON public.automations
  FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id, auth.uid()));
CREATE POLICY "managers manage automations" ON public.automations
  FOR ALL TO authenticated
  USING (public.can_manage_ai(organization_id, auth.uid()))
  WITH CHECK (public.can_manage_ai(organization_id, auth.uid()));

-- 5. Per-consumer event queue (webhook worker and automation worker
-- consume the same event_outbox independently — no shared processed flag).
CREATE TABLE IF NOT EXISTS public.automation_event_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  event_id UUID NOT NULL UNIQUE REFERENCES public.event_outbox(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  payload JSONB NOT NULL,
  origin TEXT NOT NULL DEFAULT 'system',
  chain_depth INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','processed','failed','skipped')),
  attempt_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  claim_expires_at TIMESTAMPTZ,
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_automation_event_queue_ready
  ON public.automation_event_queue (next_attempt_at)
  WHERE status IN ('pending','failed');

GRANT ALL ON public.automation_event_queue TO service_role;
ALTER TABLE public.automation_event_queue ENABLE ROW LEVEL SECURITY;
-- Service-role only. No policies for authenticated/anon.

-- 6. Trigger that fans out every new outbox event to the automation queue.
CREATE OR REPLACE FUNCTION public.tg_event_outbox_fanout_to_automations()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.automation_event_queue
    (organization_id, event_id, event_type, entity_type, entity_id, payload, origin, chain_depth)
  VALUES
    (NEW.organization_id, NEW.id, NEW.event_type, NEW.entity_type, NEW.entity_id,
     NEW.payload, NEW.origin, NEW.chain_depth)
  ON CONFLICT (event_id) DO NOTHING;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_event_outbox_fanout_automations ON public.event_outbox;
CREATE TRIGGER trg_event_outbox_fanout_automations
  AFTER INSERT ON public.event_outbox
  FOR EACH ROW EXECUTE FUNCTION public.tg_event_outbox_fanout_to_automations();

-- Backfill any existing unprocessed rows so we don't miss events already emitted.
INSERT INTO public.automation_event_queue
  (organization_id, event_id, event_type, entity_type, entity_id, payload, origin, chain_depth)
SELECT organization_id, id, event_type, entity_type, entity_id, payload, origin, chain_depth
FROM public.event_outbox
ON CONFLICT (event_id) DO NOTHING;

-- 7. Claim RPC with SKIP LOCKED + lease for concurrent workers.
CREATE OR REPLACE FUNCTION public.automation_event_claim(_limit INT DEFAULT 25)
RETURNS SETOF public.automation_event_queue
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- Recover stuck claims from crashed workers.
  UPDATE public.automation_event_queue
     SET status = 'pending', claim_expires_at = NULL
   WHERE status = 'processing'
     AND claim_expires_at IS NOT NULL
     AND claim_expires_at < now();

  RETURN QUERY
  WITH picked AS (
    SELECT id FROM public.automation_event_queue
    WHERE status IN ('pending','failed')
      AND next_attempt_at <= now()
      AND attempt_count < 8
    ORDER BY next_attempt_at ASC
    FOR UPDATE SKIP LOCKED
    LIMIT GREATEST(1, LEAST(_limit, 100))
  )
  UPDATE public.automation_event_queue q
     SET status = 'processing',
         attempt_count = q.attempt_count + 1,
         claim_expires_at = now() + interval '5 minutes'
    FROM picked
   WHERE q.id = picked.id
  RETURNING q.*;
END $$;
REVOKE ALL ON FUNCTION public.automation_event_claim(INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.automation_event_claim(INT) TO service_role;

-- 8. audit_logs already exists; no schema change needed.
