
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
  -- Only count active/invited members toward seat usage.
  IF NEW.status NOT IN ('active','invited') THEN
    RETURN NEW;
  END IF;

  SELECT value_type, num_value
    INTO _ent
    FROM public.billing_effective_entitlement(NEW.organization_id, 'team_seats');

  -- No entitlement row or non-numeric type → don't block (grandfathered).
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

DROP TRIGGER IF EXISTS tg_organization_members_enforce_seat_limit ON public.organization_members;
CREATE TRIGGER tg_organization_members_enforce_seat_limit
  BEFORE INSERT ON public.organization_members
  FOR EACH ROW EXECUTE FUNCTION public.tg_enforce_team_seat_limit();
