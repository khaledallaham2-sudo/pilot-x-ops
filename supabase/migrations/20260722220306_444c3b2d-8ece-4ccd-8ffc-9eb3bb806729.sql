
-- 1) Tighten billing_plans / billing_plan_prices SELECT to public, non-internal, active only.
DROP POLICY IF EXISTS plans_read_authenticated ON public.billing_plans;
CREATE POLICY plans_read_authenticated ON public.billing_plans
  FOR SELECT TO authenticated
  USING (status = 'active' AND is_public = true AND is_internal = false);

DROP POLICY IF EXISTS plan_prices_read_authenticated ON public.billing_plan_prices;
CREATE POLICY plan_prices_read_authenticated ON public.billing_plan_prices
  FOR SELECT TO authenticated
  USING (
    status = 'active'
    AND EXISTS (
      SELECT 1 FROM public.billing_plans p
      WHERE p.id = billing_plan_prices.plan_id
        AND p.status = 'active'
        AND p.is_public = true
        AND p.is_internal = false
    )
  );

-- 2) Revoke EXECUTE on trigger + admin-only SECURITY DEFINER functions from anon/authenticated.
-- Triggers fire as the table owner and do not need direct-call privileges.
REVOKE EXECUTE ON FUNCTION public.tg_enforce_active_ai_agents_limit() FROM anon, authenticated, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.tg_enforce_team_seat_limit() FROM anon, authenticated, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.tg_event_outbox_fanout_to_automations() FROM anon, authenticated, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.tg_meter_conversation_usage() FROM anon, authenticated, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.tg_organizations_default_subscription() FROM anon, authenticated, PUBLIC;

-- billing_effective_entitlement is only invoked server-side via the service role client.
REVOKE EXECUTE ON FUNCTION public.billing_effective_entitlement(uuid, text) FROM anon, authenticated, PUBLIC;
