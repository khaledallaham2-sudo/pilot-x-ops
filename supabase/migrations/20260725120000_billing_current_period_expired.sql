
-- =========================================================================
-- Billing hardening: expired-period fallback + atomic webhook apply
-- =========================================================================

-- ---------- 1. billing_current_period: no monthly reset after expiry ------
-- The previous version substituted the current UTC calendar month whenever
-- current_period_end <= now(). For a canceled/expired subscription that
-- silently RESET the usage window every month, handing the org a fresh free
-- budget in perpetuity. Now the calendar-month fallback only applies when
-- there is no usable subscription window at all; a subscription whose period
-- has ended keeps its real (closed) boundaries so callers see actual usage.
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

  -- No subscription row (grandfathered/internal orgs) or missing provider
  -- period bounds: fall back to the UTC calendar month for a stable window.
  -- NOTE: an expired period (_e <= now()) is NOT a fallback case — the real
  -- closed boundaries must be returned so usage does not reset monthly.
  IF _s IS NULL OR _e IS NULL THEN
    _s := date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
    _e := (_s + interval '1 month');
  END IF;
  period_start := _s;
  period_end   := _e;
  RETURN NEXT;
END $$;

REVOKE ALL ON FUNCTION public.billing_current_period(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.billing_current_period(UUID) TO service_role;

-- ---------- 2. billing_apply_subscription_event ---------------------------
-- Atomic replacement for the webhook's read-then-write ordering guard. The
-- INSERT ... ON CONFLICT DO UPDATE carries the last_event_at ordering check
-- in its WHERE clause, so concurrent out-of-order Stripe deliveries are
-- serialized by the row lock and can never regress the mirrored state.
-- Returns TRUE when the event was applied, FALSE when it was stale.
CREATE OR REPLACE FUNCTION public.billing_apply_subscription_event(
  _org UUID,
  _plan UUID,
  _provider TEXT,
  _provider_subscription_id TEXT,
  _provider_customer_id TEXT,
  _provider_price_id TEXT,
  _provider_environment TEXT,
  _status TEXT,
  _current_period_start TIMESTAMPTZ,
  _current_period_end TIMESTAMPTZ,
  _trial_start TIMESTAMPTZ,
  _trial_end TIMESTAMPTZ,
  _cancel_at_period_end BOOLEAN,
  _canceled_at TIMESTAMPTZ,
  _event_at TIMESTAMPTZ,
  _event_id TEXT
) RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.organization_subscriptions (
    organization_id, plan_id, provider, provider_subscription_id,
    provider_customer_id, provider_price_id, provider_environment, status,
    current_period_start, current_period_end, trial_start, trial_end,
    cancel_at_period_end, canceled_at, last_event_at, last_event_id
  ) VALUES (
    _org, _plan, _provider, _provider_subscription_id,
    _provider_customer_id, _provider_price_id, _provider_environment, _status,
    _current_period_start, _current_period_end, _trial_start, _trial_end,
    COALESCE(_cancel_at_period_end, false), _canceled_at, _event_at, _event_id
  )
  ON CONFLICT (organization_id) DO UPDATE SET
    plan_id = EXCLUDED.plan_id,
    provider = EXCLUDED.provider,
    provider_subscription_id = EXCLUDED.provider_subscription_id,
    provider_customer_id = EXCLUDED.provider_customer_id,
    provider_price_id = EXCLUDED.provider_price_id,
    provider_environment = EXCLUDED.provider_environment,
    status = EXCLUDED.status,
    current_period_start = EXCLUDED.current_period_start,
    current_period_end = EXCLUDED.current_period_end,
    trial_start = EXCLUDED.trial_start,
    trial_end = EXCLUDED.trial_end,
    cancel_at_period_end = EXCLUDED.cancel_at_period_end,
    canceled_at = EXCLUDED.canceled_at,
    last_event_at = EXCLUDED.last_event_at,
    last_event_id = EXCLUDED.last_event_id,
    updated_at = now()
  WHERE public.organization_subscriptions.last_event_at IS NULL
     OR public.organization_subscriptions.last_event_at <= EXCLUDED.last_event_at;
  RETURN FOUND;
END $$;

-- Webhook-only helper, called with the service role (supabaseAdmin).
REVOKE ALL ON FUNCTION public.billing_apply_subscription_event(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ, BOOLEAN, TIMESTAMPTZ, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.billing_apply_subscription_event(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ, TIMESTAMPTZ, BOOLEAN, TIMESTAMPTZ, TIMESTAMPTZ, TEXT) TO service_role;
