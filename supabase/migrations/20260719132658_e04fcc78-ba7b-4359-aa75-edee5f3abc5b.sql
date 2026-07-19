-- Stage 19: DB-level enforcement for active_ai_agents (mirrors team_seats pattern
-- with an advisory-xact lock to close the concurrent-activation race).
-- Also add pg_advisory_xact_lock to the seat trigger so the same race is closed there.
-- Stage 17: add provider_environment column so sandbox and production records
-- cannot silently mix.

-- ---------------------------------------------------------------------------
-- 1. AI agent activation guard
CREATE OR REPLACE FUNCTION public.tg_enforce_active_ai_agents_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _ent RECORD;
  _current INTEGER;
  _limit   INTEGER;
BEGIN
  -- Only concerned with rows that will be counted as active.
  IF NEW.status IS DISTINCT FROM 'active' THEN
    RETURN NEW;
  END IF;
  -- On UPDATE, if row was already active, don't recount (no delta).
  IF TG_OP = 'UPDATE' AND OLD.status = 'active' THEN
    RETURN NEW;
  END IF;

  -- Serialize concurrent activation attempts per organization. This closes
  -- the TOCTOU race where two transactions both read count = limit - 1.
  PERFORM pg_advisory_xact_lock(
    hashtextextended('active_ai_agents:' || NEW.organization_id::text, 0)
  );

  SELECT value_type, num_value
    INTO _ent
    FROM public.billing_effective_entitlement(NEW.organization_id, 'active_ai_agents');

  -- No entitlement row → grandfathered (internal plan behaviour).
  IF _ent IS NULL OR _ent.value_type IS NULL THEN
    RETURN NEW;
  END IF;

  IF _ent.value_type = 'unlimited' THEN
    RETURN NEW;
  END IF;

  IF _ent.value_type = 'number' THEN
    _limit := GREATEST(0, COALESCE(_ent.num_value, 0)::int);
    SELECT count(*) INTO _current
      FROM public.ai_agents
     WHERE organization_id = NEW.organization_id
       AND status = 'active'
       AND (TG_OP <> 'UPDATE' OR id <> NEW.id);
    IF _current >= _limit THEN
      RAISE EXCEPTION 'plan_limit_reached: active_ai_agents (used %/%)', _current + 1, _limit
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS tg_ai_agents_enforce_active_limit ON public.ai_agents;
CREATE TRIGGER tg_ai_agents_enforce_active_limit
  BEFORE INSERT OR UPDATE OF status ON public.ai_agents
  FOR EACH ROW EXECUTE FUNCTION public.tg_enforce_active_ai_agents_limit();

-- ---------------------------------------------------------------------------
-- 2. Close the same race on team_seats by adding an advisory lock.
CREATE OR REPLACE FUNCTION public.tg_enforce_team_seat_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _ent RECORD;
  _current INTEGER;
  _limit   INTEGER;
BEGIN
  IF NEW.status NOT IN ('active','invited') THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended('team_seats:' || NEW.organization_id::text, 0)
  );

  SELECT value_type, num_value
    INTO _ent
    FROM public.billing_effective_entitlement(NEW.organization_id, 'team_seats');

  IF _ent IS NULL OR _ent.value_type IS NULL THEN
    RETURN NEW;
  END IF;

  IF _ent.value_type = 'unlimited' THEN
    RETURN NEW;
  END IF;

  IF _ent.value_type = 'number' THEN
    _limit := GREATEST(0, COALESCE(_ent.num_value, 0)::int);
    SELECT count(*) INTO _current
      FROM public.organization_members
     WHERE organization_id = NEW.organization_id
       AND status IN ('active','invited');
    IF _current >= _limit THEN
      RAISE EXCEPTION 'plan_limit_reached: team_seats (used %/%)', _current, _limit
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Stage 17: provider_environment on organization_subscriptions
ALTER TABLE public.organization_subscriptions
  ADD COLUMN IF NOT EXISTS provider_environment text
    NOT NULL DEFAULT 'internal'
    CHECK (provider_environment IN ('internal','sandbox','production'));

-- Sanity: a paddle production subscription's provider_customer_id must not
-- collide with a sandbox one — enforce via a partial unique index scoped by
-- (provider, provider_environment, provider_subscription_id).
CREATE UNIQUE INDEX IF NOT EXISTS organization_subscriptions_provider_sub_uidx
  ON public.organization_subscriptions (provider, provider_environment, provider_subscription_id)
  WHERE provider_subscription_id IS NOT NULL;
