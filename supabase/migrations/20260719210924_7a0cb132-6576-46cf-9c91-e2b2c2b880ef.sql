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
  -- Cast enum to text before comparing to a string literal that is NOT
  -- a member of conversation_mode; otherwise Postgres raises
  -- "invalid input value for enum" on every update.
  IF NEW.ai_mode IS DISTINCT FROM OLD.ai_mode AND NEW.ai_mode::text = 'escalated' THEN
    PERFORM public.emit_event(NEW.organization_id, 'conversation.escalated', 'conversation', NEW.id,
      jsonb_build_object('previous_ai_mode', OLD.ai_mode));
  END IF;
  RETURN NEW;
END $$;