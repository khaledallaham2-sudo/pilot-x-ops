-- Phase 5 Stage A: Internal event bus + outbox pattern
-- Reliable durable event log used by outgoing webhooks (Stage B) and the
-- native automation engine (Stage H+). Events are written server-side inside
-- the same transaction as the state change they describe. Only the
-- service_role may write; RLS lets org members read their org's events.

CREATE TABLE IF NOT EXISTS public.event_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- Origin tracking for automation loop prevention (Stage M).
  origin TEXT NOT NULL DEFAULT 'system' CHECK (origin IN ('system','user','automation','api','webhook','ai','portal')),
  origin_actor_id UUID,
  origin_automation_run_id UUID,
  chain_depth INT NOT NULL DEFAULT 0 CHECK (chain_depth >= 0 AND chain_depth <= 8),
  -- Idempotency: dedupes duplicate emits within an org.
  dedupe_key TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','processed','failed','dead')),
  attempt_count INT NOT NULL DEFAULT 0,
  last_error TEXT,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS event_outbox_dedupe_uidx
  ON public.event_outbox (organization_id, event_type, dedupe_key)
  WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS event_outbox_org_created_idx
  ON public.event_outbox (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS event_outbox_ready_idx
  ON public.event_outbox (next_attempt_at)
  WHERE status IN ('pending','failed');
CREATE INDEX IF NOT EXISTS event_outbox_entity_idx
  ON public.event_outbox (organization_id, entity_type, entity_id);

-- GRANTS: writes are service_role only (server-side emitters). Members may
-- read their org's events for run logs / admin surfaces.
GRANT SELECT ON public.event_outbox TO authenticated;
GRANT ALL    ON public.event_outbox TO service_role;

ALTER TABLE public.event_outbox ENABLE ROW LEVEL SECURITY;

CREATE POLICY event_outbox_read_own_org
  ON public.event_outbox FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id, auth.uid()));

-- Deliberately no INSERT/UPDATE/DELETE policies for authenticated: only
-- service_role writes. This prevents frontend clients from forging events.

-- Server-side emitter. SECURITY DEFINER so trigger authors can call it
-- without needing service-role at the DB level; still refuses anon writes.
CREATE OR REPLACE FUNCTION public.emit_event(
  _org UUID,
  _event_type TEXT,
  _entity_type TEXT,
  _entity_id UUID,
  _payload JSONB DEFAULT '{}'::jsonb,
  _origin TEXT DEFAULT 'system',
  _origin_actor_id UUID DEFAULT NULL,
  _origin_automation_run_id UUID DEFAULT NULL,
  _chain_depth INT DEFAULT 0,
  _dedupe_key TEXT DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE _id UUID;
BEGIN
  IF _org IS NULL OR _event_type IS NULL OR _entity_type IS NULL THEN
    RAISE EXCEPTION 'emit_event: org, event_type and entity_type are required';
  END IF;
  IF _chain_depth > 8 THEN
    RAISE EXCEPTION 'emit_event: chain depth exceeded';
  END IF;

  INSERT INTO public.event_outbox (
    organization_id, event_type, entity_type, entity_id, payload,
    origin, origin_actor_id, origin_automation_run_id, chain_depth, dedupe_key
  ) VALUES (
    _org, _event_type, _entity_type, _entity_id, COALESCE(_payload, '{}'::jsonb),
    COALESCE(_origin,'system'), _origin_actor_id, _origin_automation_run_id,
    COALESCE(_chain_depth,0), _dedupe_key
  )
  ON CONFLICT (organization_id, event_type, dedupe_key)
    WHERE dedupe_key IS NOT NULL
    DO NOTHING
  RETURNING id INTO _id;
  RETURN _id;
END $$;

-- Lock down direct callability. Emitters call via SECURITY DEFINER triggers
-- or from server-side code that uses service_role.
REVOKE ALL ON FUNCTION public.emit_event(UUID,TEXT,TEXT,UUID,JSONB,TEXT,UUID,UUID,INT,TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.emit_event(UUID,TEXT,TEXT,UUID,JSONB,TEXT,UUID,UUID,INT,TEXT) TO service_role;

-- ---------------------------------------------------------------------------
-- Trigger-based emitters. Each fires AFTER the write inside the same tx.
-- We only emit for INSERTs / meaningful UPDATEs to avoid noise.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.tg_emit_customer_events()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.emit_event(NEW.organization_id, 'customer.created', 'customer', NEW.id,
      jsonb_build_object('email', NEW.email, 'name', NEW.name));
  ELSIF TG_OP = 'UPDATE' THEN
    PERFORM public.emit_event(NEW.organization_id, 'customer.updated', 'customer', NEW.id,
      jsonb_build_object('email', NEW.email, 'name', NEW.name));
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS tg_customers_emit ON public.customers;
CREATE TRIGGER tg_customers_emit AFTER INSERT OR UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.tg_emit_customer_events();

CREATE OR REPLACE FUNCTION public.tg_emit_company_events()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.emit_event(NEW.organization_id, 'company.created', 'company', NEW.id,
      jsonb_build_object('name', NEW.name));
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS tg_companies_emit ON public.companies;
CREATE TRIGGER tg_companies_emit AFTER INSERT ON public.companies
  FOR EACH ROW EXECUTE FUNCTION public.tg_emit_company_events();

CREATE OR REPLACE FUNCTION public.tg_emit_conversation_events()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.emit_event(NEW.organization_id, 'conversation.created', 'conversation', NEW.id,
      jsonb_build_object('channel', NEW.channel, 'subject', NEW.subject,
                         'customer_id', NEW.customer_id, 'status', NEW.status));
    RETURN NEW;
  END IF;

  -- UPDATE: emit specific transitions rather than a firehose.
  IF NEW.assigned_user_id IS DISTINCT FROM OLD.assigned_user_id
     OR NEW.assigned_team_id IS DISTINCT FROM OLD.assigned_team_id THEN
    PERFORM public.emit_event(NEW.organization_id, 'conversation.assigned', 'conversation', NEW.id,
      jsonb_build_object('assigned_user_id', NEW.assigned_user_id,
                         'assigned_team_id', NEW.assigned_team_id));
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status = 'closed' THEN
      PERFORM public.emit_event(NEW.organization_id, 'conversation.closed', 'conversation', NEW.id,
        jsonb_build_object('previous_status', OLD.status));
    END IF;
    PERFORM public.emit_event(NEW.organization_id, 'conversation.updated', 'conversation', NEW.id,
      jsonb_build_object('previous_status', OLD.status, 'status', NEW.status));
  END IF;
  IF NEW.ai_mode IS DISTINCT FROM OLD.ai_mode AND NEW.ai_mode = 'escalated' THEN
    PERFORM public.emit_event(NEW.organization_id, 'conversation.escalated', 'conversation', NEW.id,
      jsonb_build_object('previous_ai_mode', OLD.ai_mode));
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS tg_conversations_emit ON public.conversations;
CREATE TRIGGER tg_conversations_emit AFTER INSERT OR UPDATE ON public.conversations
  FOR EACH ROW EXECUTE FUNCTION public.tg_emit_conversation_events();

CREATE OR REPLACE FUNCTION public.tg_emit_message_events()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _evt TEXT;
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
                       'preview', LEFT(COALESCE(NEW.body,''), 200)));
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS tg_messages_emit ON public.messages;
CREATE TRIGGER tg_messages_emit AFTER INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.tg_emit_message_events();

CREATE OR REPLACE FUNCTION public.tg_emit_ticket_events()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.emit_event(NEW.organization_id, 'ticket.created', 'ticket', NEW.id,
      jsonb_build_object('title', NEW.title, 'status', NEW.status,
                         'priority', NEW.priority, 'customer_id', NEW.customer_id));
    RETURN NEW;
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status IN ('resolved','closed') THEN
      PERFORM public.emit_event(NEW.organization_id, 'ticket.resolved', 'ticket', NEW.id,
        jsonb_build_object('previous_status', OLD.status, 'status', NEW.status));
    END IF;
    PERFORM public.emit_event(NEW.organization_id, 'ticket.updated', 'ticket', NEW.id,
      jsonb_build_object('previous_status', OLD.status, 'status', NEW.status));
  ELSIF NEW.priority IS DISTINCT FROM OLD.priority
     OR NEW.assigned_user_id IS DISTINCT FROM OLD.assigned_user_id
     OR NEW.assigned_team_id IS DISTINCT FROM OLD.assigned_team_id THEN
    PERFORM public.emit_event(NEW.organization_id, 'ticket.updated', 'ticket', NEW.id,
      jsonb_build_object('priority', NEW.priority,
                         'assigned_user_id', NEW.assigned_user_id,
                         'assigned_team_id', NEW.assigned_team_id));
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS tg_tickets_emit ON public.tickets;
CREATE TRIGGER tg_tickets_emit AFTER INSERT OR UPDATE ON public.tickets
  FOR EACH ROW EXECUTE FUNCTION public.tg_emit_ticket_events();

CREATE OR REPLACE FUNCTION public.tg_emit_task_events()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.emit_event(NEW.organization_id, 'task.created', 'task', NEW.id,
      jsonb_build_object('title', NEW.title, 'assigned_user_id', NEW.assigned_user_id));
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS tg_tasks_emit ON public.tasks;
CREATE TRIGGER tg_tasks_emit AFTER INSERT ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.tg_emit_task_events();

CREATE OR REPLACE FUNCTION public.tg_emit_ai_escalation_events()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM public.emit_event(NEW.organization_id, 'ai.escalated', 'ai_escalation', NEW.id,
    jsonb_build_object('conversation_id', NEW.conversation_id, 'reason', NEW.reason));
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS tg_ai_escalations_emit ON public.ai_escalations;
CREATE TRIGGER tg_ai_escalations_emit AFTER INSERT ON public.ai_escalations
  FOR EACH ROW EXECUTE FUNCTION public.tg_emit_ai_escalation_events();

CREATE OR REPLACE FUNCTION public.tg_emit_knowledge_gap_events()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM public.emit_event(NEW.organization_id, 'knowledge_gap.created', 'knowledge_gap', NEW.id,
    jsonb_build_object('question', LEFT(COALESCE(NEW.question,''), 200)));
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS tg_knowledge_gaps_emit ON public.knowledge_gaps;
CREATE TRIGGER tg_knowledge_gaps_emit AFTER INSERT ON public.knowledge_gaps
  FOR EACH ROW EXECUTE FUNCTION public.tg_emit_knowledge_gap_events();

CREATE OR REPLACE FUNCTION public.tg_emit_ai_agent_events()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status = 'active' THEN
      PERFORM public.emit_event(NEW.organization_id, 'agent.activated', 'ai_agent', NEW.id,
        jsonb_build_object('name', NEW.name));
    ELSIF NEW.status = 'paused' THEN
      PERFORM public.emit_event(NEW.organization_id, 'agent.paused', 'ai_agent', NEW.id,
        jsonb_build_object('name', NEW.name));
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS tg_ai_agents_emit ON public.ai_agents;
CREATE TRIGGER tg_ai_agents_emit AFTER UPDATE ON public.ai_agents
  FOR EACH ROW EXECUTE FUNCTION public.tg_emit_ai_agent_events();

CREATE OR REPLACE FUNCTION public.tg_emit_organization_events()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM public.emit_event(NEW.id, 'organization.created', 'organization', NEW.id,
    jsonb_build_object('name', NEW.name, 'slug', NEW.slug));
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS tg_organizations_emit ON public.organizations;
CREATE TRIGGER tg_organizations_emit AFTER INSERT ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.tg_emit_organization_events();

-- Portal support-request + customer-reply events. These originate from the
-- portal HTTP endpoints, which write via service_role, so we emit via trigger
-- keyed to conversation.channel = 'customer_portal' and message.kind='customer'.
-- (Already covered by tg_messages_emit + tg_conversations_emit; we additionally
--  emit portal-specific aliases for downstream automations that want them.)
CREATE OR REPLACE FUNCTION public.tg_emit_portal_message_alias()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _ch text;
BEGIN
  IF NEW.is_internal OR NEW.kind <> 'customer' THEN RETURN NEW; END IF;
  SELECT channel::text INTO _ch FROM public.conversations WHERE id = NEW.conversation_id;
  IF _ch = 'customer_portal' THEN
    PERFORM public.emit_event(NEW.organization_id, 'portal.customer_replied', 'message', NEW.id,
      jsonb_build_object('conversation_id', NEW.conversation_id,
                         'preview', LEFT(COALESCE(NEW.body,''), 200)));
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS tg_messages_portal_alias ON public.messages;
CREATE TRIGGER tg_messages_portal_alias AFTER INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.tg_emit_portal_message_alias();

CREATE OR REPLACE FUNCTION public.tg_emit_portal_support_request_alias()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NEW.channel::text = 'customer_portal' THEN
    PERFORM public.emit_event(NEW.organization_id, 'portal.support_request_created', 'conversation', NEW.id,
      jsonb_build_object('subject', NEW.subject, 'customer_id', NEW.customer_id));
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS tg_conversations_portal_alias ON public.conversations;
CREATE TRIGGER tg_conversations_portal_alias AFTER INSERT ON public.conversations
  FOR EACH ROW EXECUTE FUNCTION public.tg_emit_portal_support_request_alias();

-- Worker helper: atomically claim a batch of pending events for processing.
-- Uses SKIP LOCKED so multiple workers do not double-claim rows.
CREATE OR REPLACE FUNCTION public.event_outbox_claim(_limit INT DEFAULT 25)
RETURNS SETOF public.event_outbox
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  RETURN QUERY
  WITH picked AS (
    SELECT id FROM public.event_outbox
    WHERE status IN ('pending','failed')
      AND next_attempt_at <= now()
      AND attempt_count < 10
    ORDER BY next_attempt_at ASC
    FOR UPDATE SKIP LOCKED
    LIMIT _limit
  )
  UPDATE public.event_outbox e
     SET status = 'processing', attempt_count = attempt_count + 1
    FROM picked
   WHERE e.id = picked.id
  RETURNING e.*;
END $$;
REVOKE ALL ON FUNCTION public.event_outbox_claim(INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.event_outbox_claim(INT) TO service_role;
