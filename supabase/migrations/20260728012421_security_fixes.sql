-- Restrict automations write access to managers only
DROP POLICY IF EXISTS "automations org access" ON public.automations;

-- Restrict webhook_endpoint_secrets SELECT to owners/admins/managers
DROP POLICY IF EXISTS webhook_secrets_select ON public.webhook_endpoint_secrets;
CREATE POLICY webhook_secrets_select ON public.webhook_endpoint_secrets
  FOR SELECT TO authenticated
  USING (public.has_org_role(organization_id, auth.uid(), ARRAY['owner','admin','manager']));
