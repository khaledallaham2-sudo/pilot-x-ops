
-- =========================================================================
-- Phase 5 Stage B: Outgoing webhook platform
-- =========================================================================

-- Enums --------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.webhook_endpoint_status AS ENUM ('active','paused','disabled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.webhook_health_state AS ENUM ('healthy','degraded','failing','disabled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.webhook_delivery_status AS ENUM ('pending','in_progress','succeeded','failed','dead');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- webhook_endpoints --------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.webhook_endpoints (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  url TEXT NOT NULL,
  status public.webhook_endpoint_status NOT NULL DEFAULT 'active',
  health_state public.webhook_health_state NOT NULL DEFAULT 'healthy',
  consecutive_failures INT NOT NULL DEFAULT 0,
  last_success_at TIMESTAMPTZ,
  last_failure_at TIMESTAMPTZ,
  last_error TEXT,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (url ~* '^https?://')
);
GRANT SELECT ON public.webhook_endpoints TO authenticated;
GRANT ALL ON public.webhook_endpoints TO service_role;
ALTER TABLE public.webhook_endpoints ENABLE ROW LEVEL SECURITY;

CREATE POLICY webhook_endpoints_select ON public.webhook_endpoints FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id, auth.uid()));
CREATE POLICY webhook_endpoints_insert ON public.webhook_endpoints FOR INSERT TO authenticated
  WITH CHECK (public.has_org_role(organization_id, auth.uid(), ARRAY['owner','admin','manager']::member_role[]));
CREATE POLICY webhook_endpoints_update ON public.webhook_endpoints FOR UPDATE TO authenticated
  USING (public.has_org_role(organization_id, auth.uid(), ARRAY['owner','admin','manager']::member_role[]))
  WITH CHECK (public.has_org_role(organization_id, auth.uid(), ARRAY['owner','admin','manager']::member_role[]));
CREATE POLICY webhook_endpoints_delete ON public.webhook_endpoints FOR DELETE TO authenticated
  USING (public.has_org_role(organization_id, auth.uid(), ARRAY['owner','admin']::member_role[]));

CREATE TRIGGER trg_webhook_endpoints_updated_at BEFORE UPDATE ON public.webhook_endpoints
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

CREATE INDEX IF NOT EXISTS webhook_endpoints_org_idx ON public.webhook_endpoints(organization_id);

-- webhook_endpoint_secrets -------------------------------------------------
-- Only hash + last4 are readable. Plaintext returned once at creation via server fn.
CREATE TABLE IF NOT EXISTS public.webhook_endpoint_secrets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint_id UUID NOT NULL REFERENCES public.webhook_endpoints(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  secret_hash TEXT NOT NULL,        -- sha256 hex of raw secret
  last4 TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  rotated_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ            -- when set, still valid for signature verification during rotation grace period
);
GRANT SELECT ON public.webhook_endpoint_secrets TO authenticated;
GRANT ALL ON public.webhook_endpoint_secrets TO service_role;
ALTER TABLE public.webhook_endpoint_secrets ENABLE ROW LEVEL SECURITY;

-- authenticated can read metadata (no plaintext stored) for their org
CREATE POLICY webhook_secrets_select ON public.webhook_endpoint_secrets FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id, auth.uid()));
-- No insert/update/delete policies => authenticated cannot write; only service_role.

CREATE INDEX IF NOT EXISTS webhook_secrets_endpoint_idx ON public.webhook_endpoint_secrets(endpoint_id);
CREATE UNIQUE INDEX IF NOT EXISTS webhook_secrets_endpoint_active_uk
  ON public.webhook_endpoint_secrets(endpoint_id) WHERE is_active = true AND expires_at IS NULL;

-- webhook_subscriptions ----------------------------------------------------
CREATE TABLE IF NOT EXISTS public.webhook_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint_id UUID NOT NULL REFERENCES public.webhook_endpoints(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (endpoint_id, event_type)
);
GRANT SELECT, INSERT, DELETE ON public.webhook_subscriptions TO authenticated;
GRANT ALL ON public.webhook_subscriptions TO service_role;
ALTER TABLE public.webhook_subscriptions ENABLE ROW LEVEL SECURITY;

CREATE POLICY webhook_subs_select ON public.webhook_subscriptions FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id, auth.uid()));
CREATE POLICY webhook_subs_insert ON public.webhook_subscriptions FOR INSERT TO authenticated
  WITH CHECK (public.has_org_role(organization_id, auth.uid(), ARRAY['owner','admin','manager']::member_role[]));
CREATE POLICY webhook_subs_delete ON public.webhook_subscriptions FOR DELETE TO authenticated
  USING (public.has_org_role(organization_id, auth.uid(), ARRAY['owner','admin','manager']::member_role[]));

CREATE INDEX IF NOT EXISTS webhook_subs_endpoint_idx ON public.webhook_subscriptions(endpoint_id);
CREATE INDEX IF NOT EXISTS webhook_subs_event_org_idx ON public.webhook_subscriptions(organization_id, event_type);

-- Tenant integrity: endpoint org must match subscription org
CREATE OR REPLACE FUNCTION public.tg_webhook_subs_same_org()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _o UUID;
BEGIN
  SELECT organization_id INTO _o FROM public.webhook_endpoints WHERE id = NEW.endpoint_id;
  IF _o IS NULL THEN RAISE EXCEPTION 'webhook_subs: endpoint % not found', NEW.endpoint_id; END IF;
  IF _o <> NEW.organization_id THEN RAISE EXCEPTION 'webhook_subs: endpoint.org <> subscription.org'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.tg_webhook_subs_same_org() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_webhook_subs_same_org BEFORE INSERT OR UPDATE ON public.webhook_subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.tg_webhook_subs_same_org();

-- webhook_deliveries -------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.webhook_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  endpoint_id UUID NOT NULL REFERENCES public.webhook_endpoints(id) ON DELETE CASCADE,
  event_id UUID REFERENCES public.event_outbox(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  status public.webhook_delivery_status NOT NULL DEFAULT 'pending',
  attempt_count INT NOT NULL DEFAULT 0,
  max_attempts INT NOT NULL DEFAULT 8,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_attempt_at TIMESTAMPTZ,
  last_http_status INT,
  last_error TEXT,
  last_response_excerpt TEXT,     -- first 1KB of body (sanitized)
  last_duration_ms INT,
  delivered_at TIMESTAMPTZ,
  is_test BOOLEAN NOT NULL DEFAULT false,
  dedupe_key TEXT,                -- typically event_id::text
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT ON public.webhook_deliveries TO authenticated;
GRANT ALL ON public.webhook_deliveries TO service_role;
ALTER TABLE public.webhook_deliveries ENABLE ROW LEVEL SECURITY;

CREATE POLICY webhook_deliveries_select ON public.webhook_deliveries FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id, auth.uid()));
-- Writes only by service_role (worker + server functions).

CREATE UNIQUE INDEX IF NOT EXISTS webhook_deliveries_dedupe_uk
  ON public.webhook_deliveries(endpoint_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS webhook_deliveries_claim_idx
  ON public.webhook_deliveries(status, next_attempt_at) WHERE status IN ('pending','failed');
CREATE INDEX IF NOT EXISTS webhook_deliveries_endpoint_idx
  ON public.webhook_deliveries(endpoint_id, created_at DESC);
CREATE INDEX IF NOT EXISTS webhook_deliveries_org_idx
  ON public.webhook_deliveries(organization_id, created_at DESC);

CREATE TRIGGER trg_webhook_deliveries_updated_at BEFORE UPDATE ON public.webhook_deliveries
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- =========================================================================
-- Worker helper: atomically claim due deliveries
-- =========================================================================
CREATE OR REPLACE FUNCTION public.webhook_deliveries_claim(_limit INT DEFAULT 25)
RETURNS SETOF public.webhook_deliveries
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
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
         updated_at = now()
    FROM picked
   WHERE d.id = picked.id
   RETURNING d.*;
END $$;
REVOKE ALL ON FUNCTION public.webhook_deliveries_claim(INT) FROM PUBLIC, anon, authenticated;

-- =========================================================================
-- Endpoint health bookkeeping
-- =========================================================================
CREATE OR REPLACE FUNCTION public.webhook_endpoint_record_result(
  _endpoint UUID, _success BOOLEAN, _error TEXT DEFAULT NULL
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _fails INT;
BEGIN
  IF _success THEN
    UPDATE public.webhook_endpoints
       SET consecutive_failures = 0,
           last_success_at = now(),
           last_error = NULL,
           health_state = CASE WHEN status = 'disabled' THEN 'disabled' ELSE 'healthy' END,
           updated_at = now()
     WHERE id = _endpoint;
  ELSE
    UPDATE public.webhook_endpoints
       SET consecutive_failures = consecutive_failures + 1,
           last_failure_at = now(),
           last_error = LEFT(COALESCE(_error,''), 500),
           updated_at = now()
     WHERE id = _endpoint
     RETURNING consecutive_failures INTO _fails;

    UPDATE public.webhook_endpoints
       SET health_state = CASE
             WHEN status = 'disabled' THEN 'disabled'
             WHEN _fails >= 20 THEN 'failing'
             WHEN _fails >= 5 THEN 'degraded'
             ELSE health_state
           END,
           status = CASE WHEN _fails >= 50 THEN 'paused'::webhook_endpoint_status ELSE status END
     WHERE id = _endpoint;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.webhook_endpoint_record_result(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;
