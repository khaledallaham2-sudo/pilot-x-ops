-- Restore crash recovery after the original automation table migration.
CREATE OR REPLACE FUNCTION public.automation_event_claim(_limit INT DEFAULT 25)
RETURNS SETOF public.automation_event_queue
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- Recover stuck claims from crashed workers (queue rows).
  UPDATE public.automation_event_queue
     SET status = 'pending', claim_expires_at = NULL
   WHERE status = 'processing'
     AND claim_expires_at IS NOT NULL
     AND claim_expires_at < now();

  -- Recover stuck automation_runs from crashed workers.
  -- A run stuck in 'running' for >5 minutes means the worker died. Mark it
  -- 'failed' so the unique constraint (automation_id, source_event_id) no
  -- longer blocks re-execution when the event is reprocessed.
  UPDATE public.automation_runs
     SET status = 'failed',
         error_summary = 'worker crash recovery: run stuck in running state',
         completed_at = now()
   WHERE status = 'running'
     AND started_at < now() - interval '5 minutes';

  RETURN QUERY
  WITH picked AS (
    SELECT id FROM public.automation_event_queue
    WHERE status IN ('pending','failed')
      AND next_attempt_at <= now()
      AND attempt_count < 8
    ORDER BY next_attempt_at ASC
    FOR UPDATE SKIP LOCKED
    LIMIT GREATEST(1, LEAST(_limit, 100))
  )
  UPDATE public.automation_event_queue q
     SET status = 'processing',
         attempt_count = q.attempt_count + 1,
         claim_expires_at = now() + interval '5 minutes'
    FROM picked
   WHERE q.id = picked.id
  RETURNING q.*;
END $$;
REVOKE ALL ON FUNCTION public.automation_event_claim(INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.automation_event_claim(INT) TO service_role;

-- Explicit service grants: do not depend on deployment-specific default ACLs.
GRANT EXECUTE ON FUNCTION public.portal_rate_limit_consume(UUID, TEXT, TEXT, INT) TO service_role;
GRANT EXECUTE ON FUNCTION public.visitor_rate_limit_consume(UUID, UUID, TEXT, INT) TO service_role;

-- Member-wide policies made the viewer role writable through the direct API.
-- Restrictive mutation policies intersect existing permissions; SELECT is unchanged.
DO $migration$
DECLARE t text; predicate text;
BEGIN
  FOR t IN
    SELECT c.table_name FROM information_schema.columns c
    JOIN information_schema.tables tbl USING (table_schema, table_name)
    WHERE c.table_schema = 'public' AND c.column_name = 'organization_id'
      AND tbl.table_type = 'BASE TABLE'
  LOOP
    predicate := 'public.has_org_role(organization_id, auth.uid(), ARRAY[''owner'',''admin'',''manager'',''agent'']::public.member_role[])';
    EXECUTE format('DROP POLICY IF EXISTS staff_insert_guard ON public.%I', t);
    EXECUTE format('CREATE POLICY staff_insert_guard ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (%s)', t, predicate);
    EXECUTE format('DROP POLICY IF EXISTS staff_update_guard ON public.%I', t);
    EXECUTE format('CREATE POLICY staff_update_guard ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING (%s) WITH CHECK (%s)', t, predicate, predicate);
    EXECUTE format('DROP POLICY IF EXISTS staff_delete_guard ON public.%I', t);
    EXECUTE format('CREATE POLICY staff_delete_guard ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING (%s)', t, predicate);
  END LOOP;
END $migration$;

-- team_members inherits its organization through teams.
CREATE OR REPLACE FUNCTION public.can_edit_team(_team UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.teams WHERE id = _team
    AND public.has_org_role(organization_id, auth.uid(), ARRAY['owner','admin','manager','agent']::public.member_role[]));
$$;
REVOKE ALL ON FUNCTION public.can_edit_team(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_edit_team(UUID) TO authenticated, service_role;
DROP POLICY IF EXISTS staff_insert_guard ON public.team_members;
CREATE POLICY staff_insert_guard ON public.team_members AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (public.can_edit_team(team_id));
DROP POLICY IF EXISTS staff_update_guard ON public.team_members;
CREATE POLICY staff_update_guard ON public.team_members AS RESTRICTIVE FOR UPDATE TO authenticated USING (public.can_edit_team(team_id)) WITH CHECK (public.can_edit_team(team_id));
DROP POLICY IF EXISTS staff_delete_guard ON public.team_members;
CREATE POLICY staff_delete_guard ON public.team_members AS RESTRICTIVE FOR DELETE TO authenticated USING (public.can_edit_team(team_id));
