
-- 1. Append-only ledger table -------------------------------------------------
CREATE TABLE IF NOT EXISTS public.billing_usage_ledger (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  metric          TEXT NOT NULL,
  quantity        BIGINT NOT NULL,
  source_type     TEXT NOT NULL,          -- 'ai_interaction' | 'automation_run' | 'api_request' | 'webhook_delivery' | 'conversation' | ...
  source_id       TEXT,                    -- free-form; usually a UUID or composite string
  occurred_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  period_start    TIMESTAMPTZ,             -- snapshot of billing period at insert (denormalized)
  period_end      TIMESTAMPTZ,
  idempotency_key TEXT NOT NULL,
  metadata        JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT billing_usage_quantity_nonneg CHECK (quantity >= 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS billing_usage_ledger_idem_uq
  ON public.billing_usage_ledger (organization_id, metric, idempotency_key);
CREATE INDEX IF NOT EXISTS billing_usage_ledger_org_metric_time_idx
  ON public.billing_usage_ledger (organization_id, metric, occurred_at DESC);

GRANT SELECT ON public.billing_usage_ledger TO authenticated;
GRANT ALL   ON public.billing_usage_ledger TO service_role;

ALTER TABLE public.billing_usage_ledger ENABLE ROW LEVEL SECURITY;

CREATE POLICY "usage_ledger_read_own_org"
  ON public.billing_usage_ledger
  FOR SELECT
  TO authenticated
  USING (public.is_org_member(organization_id, auth.uid()));

-- No INSERT/UPDATE/DELETE policies for authenticated: writes flow through
-- server-side helpers with the service role only. Extra belt-and-braces:
-- block UPDATE/DELETE regardless of role via a trigger.
CREATE OR REPLACE FUNCTION public.tg_billing_usage_ledger_immutable()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'billing_usage_ledger is append-only'
    USING ERRCODE = 'insufficient_privilege';
END $$;

DROP TRIGGER IF EXISTS tg_billing_usage_ledger_no_update ON public.billing_usage_ledger;
CREATE TRIGGER tg_billing_usage_ledger_no_update
  BEFORE UPDATE OR DELETE ON public.billing_usage_ledger
  FOR EACH ROW EXECUTE FUNCTION public.tg_billing_usage_ledger_immutable();

-- 2. Billing period helper ----------------------------------------------------
-- Returns (period_start, period_end) for an organization. Uses the mirrored
-- subscription window when both bounds are present; otherwise falls back to
-- the UTC calendar month so grandfathered/internal orgs still get a stable
-- window.
CREATE OR REPLACE FUNCTION public.billing_current_period(_org UUID)
RETURNS TABLE(period_start TIMESTAMPTZ, period_end TIMESTAMPTZ)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE _s TIMESTAMPTZ; _e TIMESTAMPTZ;
BEGIN
  SELECT current_period_start, current_period_end INTO _s, _e
    FROM public.organization_subscriptions
   WHERE organization_id = _org
   LIMIT 1;

  IF _s IS NULL OR _e IS NULL OR _e <= now() THEN
    -- Fallback: UTC calendar month.
    _s := date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
    _e := (_s + interval '1 month');
  END IF;
  period_start := _s;
  period_end   := _e;
  RETURN NEXT;
END $$;

REVOKE ALL ON FUNCTION public.billing_current_period(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.billing_current_period(UUID) TO service_role;

-- 3. Usage aggregation helper -------------------------------------------------
CREATE OR REPLACE FUNCTION public.billing_usage_current_period(_org UUID, _metric TEXT)
RETURNS BIGINT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE _s TIMESTAMPTZ; _e TIMESTAMPTZ; _sum BIGINT;
BEGIN
  IF _org IS NULL OR _metric IS NULL THEN RETURN 0; END IF;
  SELECT period_start, period_end INTO _s, _e FROM public.billing_current_period(_org);
  SELECT COALESCE(SUM(quantity), 0) INTO _sum
    FROM public.billing_usage_ledger
   WHERE organization_id = _org
     AND metric = _metric
     AND occurred_at >= _s
     AND occurred_at <  _e;
  RETURN _sum;
END $$;

-- Callers-of-record are server-side helpers using the service role. Deny
-- direct client execution — usage numbers are safely read via the RLS-guarded
-- table for org members. Server code uses supabaseAdmin.
REVOKE ALL ON FUNCTION public.billing_usage_current_period(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.billing_usage_current_period(UUID, TEXT) TO service_role;

-- 4. Seed entitlements for newly authoritative metrics ------------------------
-- Existing plans (starter/professional/business/enterprise/internal) get
-- explicit limits for token/cost/storage metrics. Internal = unlimited so
-- grandfathered organizations never accidentally hit a cap. Commercial plans
-- receive placeholder caps; they are only enforced once a paying subscription
-- is attached in a later stage.
INSERT INTO public.billing_entitlements (plan_id, feature_key, value_type, num_value)
SELECT p.id, m.feature_key, m.value_type, m.num_value
  FROM public.billing_plans p
  CROSS JOIN LATERAL (VALUES
    -- (feature_key,          starter,      professional, business,   enterprise, internal)
    ('ai_input_tokens',     500000,       5000000,      25000000,   100000000,  NULL),
    ('ai_output_tokens',    200000,       2000000,      10000000,   50000000,   NULL),
    ('ai_estimated_cost',   10,           100,          500,        2500,       NULL),
    ('knowledge_storage',   100,          1000,         10000,      100000,     NULL)
  ) AS x(feature_key, starter, professional, business, enterprise, internal)
  CROSS JOIN LATERAL (VALUES (
    x.feature_key,
    CASE p.code
      WHEN 'starter'      THEN 'number'
      WHEN 'professional' THEN 'number'
      WHEN 'business'     THEN 'number'
      WHEN 'enterprise'   THEN 'number'
      WHEN 'internal'     THEN 'unlimited'
      ELSE 'number'
    END,
    CASE p.code
      WHEN 'starter'      THEN x.starter
      WHEN 'professional' THEN x.professional
      WHEN 'business'     THEN x.business
      WHEN 'enterprise'   THEN x.enterprise
      WHEN 'internal'     THEN NULL
      ELSE 0
    END
  )) AS m(feature_key, value_type, num_value)
  WHERE NOT EXISTS (
    SELECT 1 FROM public.billing_entitlements be
     WHERE be.plan_id = p.id AND be.feature_key = m.feature_key
  );
