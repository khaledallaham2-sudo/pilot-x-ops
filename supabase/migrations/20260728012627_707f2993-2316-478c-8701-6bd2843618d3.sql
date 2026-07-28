
CREATE TABLE IF NOT EXISTS public.org_notification_settings (
  organization_id UUID PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  notification_email TEXT,
  slack_webhook_url TEXT,
  notify_on_escalation BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.org_notification_settings TO authenticated;
GRANT ALL ON public.org_notification_settings TO service_role;

ALTER TABLE public.org_notification_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "org_notify_manage" ON public.org_notification_settings
  FOR ALL TO authenticated
  USING (public.has_org_role(organization_id, auth.uid(), ARRAY['owner','admin','manager']::member_role[]))
  WITH CHECK (public.has_org_role(organization_id, auth.uid(), ARRAY['owner','admin','manager']::member_role[]));

CREATE TRIGGER trg_org_notify_updated
  BEFORE UPDATE ON public.org_notification_settings
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();
