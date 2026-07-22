
-- Restrict billing_entitlements read to the entitlements of the plan the
-- caller's org actually subscribes to. Previous policy used USING (true),
-- which exposed every plan's feature configuration to every authenticated user.
DROP POLICY IF EXISTS "entitlements_read_authenticated" ON public.billing_entitlements;
CREATE POLICY "entitlements_read_own_plan"
  ON public.billing_entitlements
  FOR SELECT
  TO authenticated
  USING (
    plan_id IN (
      SELECT s.plan_id
      FROM public.organization_subscriptions s
      WHERE s.organization_id IN (SELECT public.my_org_ids())
    )
  );

-- SECURITY DEFINER functions that should never be callable directly by
-- anon/authenticated. `portal_resolve_public` is invoked through the
-- service-role admin client from public portal endpoints;
-- `api_key_active_count` is a server-side helper; the ledger-immutable
-- trigger function must only run as a trigger.
REVOKE EXECUTE ON FUNCTION public.portal_resolve_public(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.api_key_active_count(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.tg_billing_usage_ledger_immutable() FROM PUBLIC, anon, authenticated;
