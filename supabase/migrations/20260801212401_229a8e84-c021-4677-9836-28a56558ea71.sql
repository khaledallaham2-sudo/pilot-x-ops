DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'api_key_credentials','internal_secrets','widget_signing_secrets',
    'visitor_sessions','portal_sessions','portal_rate_limits',
    'visitor_message_rate_limits','api_rate_limits','api_idempotency_keys',
    'api_key_auth_failures','inbound_email_events','billing_provider_events'
  ] LOOP
    IF to_regclass('public.'||t) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
      EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
      EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
      EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
      EXECUTE format($f$COMMENT ON TABLE public.%I IS 'Internal system table: service_role only. Fail-closed by design - no anon/authenticated grants or RLS policies may be added.'$f$, t);
    END IF;
  END LOOP;
END $$;