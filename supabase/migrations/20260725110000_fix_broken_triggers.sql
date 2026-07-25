-- =====================================================================
-- OpsPilot trigger repair migration.
--
-- 1. tg_emit_knowledge_gap_events() referenced NEW.question, but
--    knowledge_gaps has no 'question' column (the column is
--    'normalized_question'). Every INSERT into knowledge_gaps raised
--    42703 (undefined column) and rolled back.
--
-- 2. widget_signing_secrets has a BEFORE UPDATE trigger executing
--    tg_set_updated_at(), but the table has no updated_at column.
--    Every UPDATE (i.e. every widget secret rotation via upsert) raised
--    "record new has no field updated_at". The table already tracks
--    rotation via rotated_at, so the trigger is dropped — no column added.
--
-- 3. tg_emit_conversation_events() compared NEW.ai_mode::text = 'escalated',
--    but 'escalated' is not a member of the conversation_mode enum, so
--    'conversation.escalated' could never fire. Escalations actually
--    happen via INSERTs into ai_escalations (both app escalation paths
--    write there, and conversation_id is NOT NULL there), so the event is
--    now emitted from tg_emit_ai_escalation_events() alongside
--    'ai.escalated', and the dead branch is removed from the
--    conversation emitter.
--
-- Idempotent: CREATE OR REPLACE / DROP ... IF EXISTS only. CREATE OR
-- REPLACE preserves the existing REVOKE/GRANTs on these functions.
-- =====================================================================

-- 1. knowledge_gaps emitter: use the real column name.
CREATE OR REPLACE FUNCTION public.tg_emit_knowledge_gap_events()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM public.emit_event(NEW.organization_id, 'knowledge_gap.created', 'knowledge_gap', NEW.id,
    jsonb_build_object('question', LEFT(COALESCE(NEW.normalized_question,''), 200)));
  RETURN NEW;
END $$;

-- 2. Drop the updated_at trigger on a table that has no updated_at column.
DROP TRIGGER IF EXISTS widget_signing_secrets_set_updated_at ON public.widget_signing_secrets;

-- 3a. Emit 'conversation.escalated' when an escalation actually happens:
--     a row is inserted into ai_escalations.
CREATE OR REPLACE FUNCTION public.tg_emit_ai_escalation_events()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM public.emit_event(NEW.organization_id, 'ai.escalated', 'ai_escalation', NEW.id,
    jsonb_build_object('conversation_id', NEW.conversation_id, 'reason', NEW.reason));
  PERFORM public.emit_event(NEW.organization_id, 'conversation.escalated', 'conversation', NEW.conversation_id,
    jsonb_build_object('ai_escalation_id', NEW.id, 'reason', NEW.reason));
  RETURN NEW;
END $$;

-- 3b. Conversation emitter: remove the dead 'escalated' branch.
--     'conversation.escalated' is emitted by tg_emit_ai_escalation_events()
--     on ai_escalations insert; ai_mode can never hold the value
--     'escalated' (not a member of conversation_mode).
CREATE OR REPLACE FUNCTION public.tg_emit_conversation_events() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.emit_event(NEW.organization_id, 'conversation.created', 'conversation', NEW.id,
      jsonb_build_object('channel', NEW.channel, 'subject', NEW.subject,
                         'customer_id', NEW.customer_id, 'status', NEW.status));
    RETURN NEW;
  END IF;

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
  RETURN NEW;
END $$;
