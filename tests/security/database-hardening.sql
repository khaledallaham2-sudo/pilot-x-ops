-- Synthetic tenants only. Run through scripts/check-database-security.py.
BEGIN;
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  ('10000000-0000-4000-8000-000000000001', 'owner-a@example.invalid', '{}'),
  ('10000000-0000-4000-8000-000000000002', 'owner-b@example.invalid', '{}'),
  ('10000000-0000-4000-8000-000000000003', 'viewer@example.invalid', '{}');
INSERT INTO public.organizations (id, name, created_by) VALUES
  ('20000000-0000-4000-8000-000000000001', 'Test A', '10000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000002', 'Test B', '10000000-0000-4000-8000-000000000002');
INSERT INTO public.organization_members (organization_id, user_id, role) VALUES
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'owner'),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'owner'),
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000003', 'viewer');
INSERT INTO public.customers (id, organization_id, full_name) VALUES
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'A customer'),
  ('30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 'B customer');
INSERT INTO public.teams (id, organization_id, name) VALUES
  ('40000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Team A');

SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM public.customers;
  IF n <> 1 THEN RAISE EXCEPTION 'Tenant SELECT isolation failed'; END IF;
  BEGIN
    INSERT INTO public.customers (organization_id, full_name) VALUES ('20000000-0000-4000-8000-000000000001', 'Viewer write');
    RAISE EXCEPTION 'Viewer INSERT unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  UPDATE public.customers SET full_name='Viewer write';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'Viewer UPDATE unexpectedly succeeded'; END IF;
  DELETE FROM public.customers;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'Viewer DELETE unexpectedly succeeded'; END IF;
  BEGIN
    INSERT INTO public.team_members(team_id,user_id) VALUES ('40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003');
    RAISE EXCEPTION 'Viewer team write unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
SET LOCAL ROLE authenticated;
DO $$ DECLARE n int;
BEGIN
  UPDATE public.customers SET full_name='Owner updated';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Owner UPDATE or tenant isolation failed'; END IF;
  BEGIN
    INSERT INTO public.customers (organization_id, full_name) VALUES ('20000000-0000-4000-8000-000000000002', 'Cross-tenant write');
    RAISE EXCEPTION 'Cross-tenant INSERT unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;

DO $$ DECLARE t text; r text;
BEGIN
  FOREACH t IN ARRAY ARRAY['api_key_credentials','widget_signing_secrets','visitor_sessions','portal_sessions','api_idempotency_keys','billing_provider_events'] LOOP
    FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
      IF has_table_privilege(r, 'public.'||t, 'SELECT') OR has_table_privilege(r, 'public.'||t, 'INSERT') THEN
        RAISE EXCEPTION '% can access internal table %', r, t;
      END IF;
    END LOOP;
  END LOOP;
  IF has_function_privilege('anon','public.portal_rate_limit_consume(uuid,text,text,integer)','EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous users can consume private rate buckets';
  END IF;
END $$;
SET LOCAL ROLE service_role;
DO $$ DECLARE n int;
BEGIN
  SELECT public.portal_rate_limit_consume('20000000-0000-4000-8000-000000000001','test:ip','portal_visit',600) INTO n;
  IF n <> 1 THEN RAISE EXCEPTION 'Rate counter did not start at one'; END IF;
  SELECT public.portal_rate_limit_consume('20000000-0000-4000-8000-000000000001','test:ip','portal_visit',600) INTO n;
  IF n <> 2 THEN RAISE EXCEPTION 'Rate counter did not increment atomically'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
