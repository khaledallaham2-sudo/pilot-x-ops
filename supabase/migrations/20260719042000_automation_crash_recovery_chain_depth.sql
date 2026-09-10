-- =====================================================================
-- OpsPilot Phase 5 — Automation engine crash-recovery + chain-depth fix.
--
-- Problem 1 (P4 crash recovery): When a worker crashes after creating a
-- 'running' automation_run but before completing it, the run stays stuck
-- forever. The queue row gets reclaimed, but the duplicate-run INSERT is
-- blocked by the unique constraint, so the work is never redone.
--
-- Fix: Add stale-run recovery to automation_event_claim. Before claiming new
-- events, mark any runs stuck in 'running' for >5 minutes as 'failed' so the
-- unique constraint no longer blocks re-execution on the next claim cycle.
--
-- Problem 2 (P6/P7 chain depth): Trigger-based emitters (tg_conversations_emit
-- etc.) call emit_event with default chain_depth=0 and origin='system', so
-- automation-driven cascading writes don't propagate chain depth. This means
-- indirect loops (A→B→A) aren't bounded at the DB level.
--
-- Fix: The engine already checks chain_depth >= MAX_CHAIN_DEPTH at the entry
-- point. The queue carries the event's chain_depth. However, when an automation
-- action triggers a DB write that re-emits an event, the new event gets
-- depth=0. We add a session-level variable that trigger emitters can check to
-- forward the originating chain depth. This is set by the worker before
-- executing actions and cleared after.
--
-- Additive, idempotent. Applied on top of all existing migrations.
-- =====================================================================

-- 1. Stale-run recovery in automation_event_claim.
--    Drops and recreates the function with a pre-pass that fails stuck runs.
-- Fresh installs reach this file before the automation tables exist.
-- The forward repair migration installs the claim function after those tables.
DO $migration$ BEGIN
IF to_regclass('public.automation_event_queue') IS NOT NULL THEN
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
END IF;
END $migration$;

-- 2. Chain-depth propagation via session variable.
--    The automation worker sets app.automation_chain_depth before executing
--    actions and clears it after. Trigger emitters read it to forward depth.
--    Default is 0 when not set (manual/user writes), so existing behavior
--    is unchanged.

-- Helper to read the current automation chain depth (0 if not in an automation context).
CREATE OR REPLACE FUNCTION public.current_automation_chain_depth()
RETURNS INT LANGUAGE sql STABLE AS $$
  SELECT COALESCE(NULLIF(current_setting('app.automation_chain_depth', true), '')::int, 0);
$$;
-- Note: this function is NOT SECURITY DEFINER — it just reads a session var.
-- No REVOKE needed: reading a session GUC is safe.

-- Update the conversation emitter to forward chain depth when in automation context.
-- Only re-emit the AFTER UPDATE function to include chain-depth forwarding.
CREATE OR REPLACE FUNCTION public.tg_emit_conversation_events()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _depth INT := public.current_automation_chain_depth();
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.emit_event(NEW.organization_id, 'conversation.created', 'conversation', NEW.id,
      jsonb_build_object('channel', NEW.channel, 'subject', NEW.subject,
                         'customer_id', NEW.customer_id, 'status', NEW.status),
      _origin => CASE WHEN _depth > 0 THEN 'automation' ELSE 'system' END,
      _chain_depth => _depth);
    RETURN NEW;
  END IF;

  IF NEW.assigned_user_id IS DISTINCT FROM OLD.assigned_user_id
     OR NEW.assigned_team_id IS DISTINCT FROM OLD.assigned_team_id THEN
    PERFORM public.emit_event(NEW.organization_id, 'conversation.assigned', 'conversation', NEW.id,
      jsonb_build_object('assigned_user_id', NEW.assigned_user_id,
                         'assigned_team_id', NEW.assigned_team_id),
      _origin => CASE WHEN _depth > 0 THEN 'automation' ELSE 'system' END,
      _chain_depth => _depth);
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status = 'closed' THEN
      PERFORM public.emit_event(NEW.organization_id, 'conversation.closed', 'conversation', NEW.id,
        jsonb_build_object('previous_status', OLD.status),
        _origin => CASE WHEN _depth > 0 THEN 'automation' ELSE 'system' END,
        _chain_depth => _depth);
    END IF;
    PERFORM public.emit_event(NEW.organization_id, 'conversation.updated', 'conversation', NEW.id,
      jsonb_build_object('previous_status', OLD.status, 'status', NEW.status),
      _origin => CASE WHEN _depth > 0 THEN 'automation' ELSE 'system' END,
      _chain_depth => _depth);
  END IF;
  IF NEW.ai_mode IS DISTINCT FROM OLD.ai_mode AND NEW.ai_mode = 'escalated' THEN
    PERFORM public.emit_event(NEW.organization_id, 'conversation.escalated', 'conversation', NEW.id,
      jsonb_build_object('previous_ai_mode', OLD.ai_mode),
      _origin => CASE WHEN _depth > 0 THEN 'automation' ELSE 'system' END,
      _chain_depth => _depth);
  END IF;
  RETURN NEW;
END $$;

-- Similarly update the message + ticket emitters for chain-depth forwarding.
CREATE OR REPLACE FUNCTION public.tg_emit_message_events()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _evt TEXT; _depth INT := public.current_automation_chain_depth();
BEGIN
  IF NEW.is_internal THEN RETURN NEW; END IF;
  _evt := CASE NEW.kind
    WHEN 'customer' THEN 'message.customer_created'
    WHEN 'agent'    THEN 'message.human_created'
    WHEN 'ai'       THEN 'message.ai_created'
    ELSE NULL END;
  IF _evt IS NULL THEN RETURN NEW; END IF;
  PERFORM public.emit_event(NEW.organization_id, _evt, 'message', NEW.id,
    jsonb_build_object('conversation_id', NEW.conversation_id,
                       'kind', NEW.kind,
                       'preview', LEFT(COALESCE(NEW.body,''), 200)),
    _origin => CASE WHEN _depth > 0 THEN 'automation' ELSE 'system' END,
    _chain_depth => _depth);
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.tg_emit_ticket_events()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _depth INT := public.current_automation_chain_depth();
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.emit_event(NEW.organization_id, 'ticket.created', 'ticket', NEW.id,
      jsonb_build_object('title', NEW.title, 'status', NEW.status,
                         'priority', NEW.priority, 'customer_id', NEW.customer_id),
      _origin => CASE WHEN _depth > 0 THEN 'automation' ELSE 'system' END,
      _chain_depth => _depth);
    RETURN NEW;
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status IN ('resolved','closed') THEN
      PERFORM public.emit_event(NEW.organization_id, 'ticket.resolved', 'ticket', NEW.id,
        jsonb_build_object('previous_status', OLD.status, 'status', NEW.status),
        _origin => CASE WHEN _depth > 0 THEN 'automation' ELSE 'system' END,
        _chain_depth => _depth);
    END IF;
    PERFORM public.emit_event(NEW.organization_id, 'ticket.updated', 'ticket', NEW.id,
      jsonb_build_object('previous_status', OLD.status, 'status', NEW.status),
      _origin => CASE WHEN _depth > 0 THEN 'automation' ELSE 'system' END,
      _chain_depth => _depth);
  ELSIF NEW.priority IS DISTINCT FROM OLD.priority
     OR NEW.assigned_user_id IS DISTINCT FROM OLD.assigned_user_id
     OR NEW.assigned_team_id IS DISTINCT FROM OLD.assigned_team_id THEN
    PERFORM public.emit_event(NEW.organization_id, 'ticket.updated', 'ticket', NEW.id,
      jsonb_build_object('priority', NEW.priority,
                         'assigned_user_id', NEW.assigned_user_id,
                         'assigned_team_id', NEW.assigned_team_id),
      _origin => CASE WHEN _depth > 0 THEN 'automation' ELSE 'system' END,
      _chain_depth => _depth);
  END IF;
  RETURN NEW;
END $$;
