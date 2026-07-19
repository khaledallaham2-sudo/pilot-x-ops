
-- Internal, non-auth-gated resolver for use by SECURITY DEFINER triggers.
CREATE OR REPLACE FUNCTION public.billing_effective_entitlement_internal(_org uuid, _feature text)
RETURNS TABLE(value_type text, bool_value boolean, num_value bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _plan UUID;
BEGIN
  SELECT s.plan_id INTO _plan
    FROM public.organization_subscriptions s
   WHERE s.organization_id = _org;
  IF _plan IS NULL THEN
    RETURN QUERY SELECT NULL::text, NULL::boolean, NULL::bigint;
    RETURN;
  END IF;

  RETURN QUERY
  SELECT o.value_type, o.bool_value, o.num_value
    FROM public.organization_entitlement_overrides o
   WHERE o.organization_id = _org AND o.feature_key = _feature;
  IF FOUND THEN RETURN; END IF;

  RETURN QUERY
  SELECT e.value_type, e.bool_value, e.num_value
    FROM public.billing_entitlements e
   WHERE e.plan_id = _plan AND e.feature_key = _feature;
END $$;

REVOKE ALL ON FUNCTION public.billing_effective_entitlement_internal(uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.tg_enforce_team_seat_limit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _ent RECORD; _current INTEGER; _limit INTEGER;
BEGIN
  IF NEW.status NOT IN ('active','invited') THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('team_seats:' || NEW.organization_id::text, 0));

  SELECT value_type, num_value INTO _ent
    FROM public.billing_effective_entitlement_internal(NEW.organization_id, 'team_seats');

  IF _ent IS NULL OR _ent.value_type IS NULL THEN RETURN NEW; END IF;
  IF _ent.value_type = 'unlimited' THEN RETURN NEW; END IF;

  IF _ent.value_type = 'number' THEN
    _limit := GREATEST(0, COALESCE(_ent.num_value, 0)::int);
    SELECT count(*) INTO _current FROM public.organization_members
     WHERE organization_id = NEW.organization_id AND status IN ('active','invited');
    IF _current >= _limit THEN
      RAISE EXCEPTION 'plan_limit_reached: team_seats (used %/%)', _current, _limit
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.tg_enforce_active_ai_agents_limit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _ent RECORD; _current INTEGER; _limit INTEGER;
BEGIN
  IF NEW.status IS DISTINCT FROM 'active' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'active' THEN RETURN NEW; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('active_ai_agents:' || NEW.organization_id::text, 0));

  SELECT value_type, num_value INTO _ent
    FROM public.billing_effective_entitlement_internal(NEW.organization_id, 'active_ai_agents');

  IF _ent IS NULL OR _ent.value_type IS NULL THEN RETURN NEW; END IF;
  IF _ent.value_type = 'unlimited' THEN RETURN NEW; END IF;

  IF _ent.value_type = 'number' THEN
    _limit := GREATEST(0, COALESCE(_ent.num_value, 0)::int);
    SELECT count(*) INTO _current FROM public.ai_agents
     WHERE organization_id = NEW.organization_id AND status = 'active'
       AND (TG_OP <> 'UPDATE' OR id <> NEW.id);
    IF _current >= _limit THEN
      RAISE EXCEPTION 'plan_limit_reached: active_ai_agents (used %/%)', _current + 1, _limit
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
