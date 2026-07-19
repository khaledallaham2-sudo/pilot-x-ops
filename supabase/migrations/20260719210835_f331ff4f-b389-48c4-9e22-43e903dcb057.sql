CREATE OR REPLACE FUNCTION public.tg_conversations_same_org() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _c UUID;
BEGIN
  IF NEW.customer_id IS NOT NULL THEN
    SELECT organization_id INTO _c FROM public.customers WHERE id = NEW.customer_id;
    IF _c IS NULL THEN RAISE EXCEPTION 'conversations_same_org: customer % not found', NEW.customer_id; END IF;
    IF _c <> NEW.organization_id THEN RAISE EXCEPTION 'conversations_same_org: customer.org % <> conv.org %', _c, NEW.organization_id; END IF;
  END IF;
  IF NEW.ai_agent_id IS NOT NULL THEN
    SELECT organization_id INTO _c FROM public.ai_agents WHERE id = NEW.ai_agent_id;
    IF _c IS NULL THEN RAISE EXCEPTION 'conversations_same_org: ai_agent % not found', NEW.ai_agent_id; END IF;
    IF _c <> NEW.organization_id THEN RAISE EXCEPTION 'conversations_same_org: ai_agent.org % <> conv.org %', _c, NEW.organization_id; END IF;
  END IF;
  IF NEW.channel_account_id IS NOT NULL THEN
    SELECT organization_id INTO _c FROM public.channel_accounts WHERE id = NEW.channel_account_id;
    IF _c IS NULL THEN RAISE EXCEPTION 'conversations_same_org: channel_account % not found', NEW.channel_account_id; END IF;
    IF _c <> NEW.organization_id THEN RAISE EXCEPTION 'conversations_same_org: channel_account.org % <> conv.org %', _c, NEW.organization_id; END IF;
  END IF;
  IF NEW.assigned_team_id IS NOT NULL THEN
    SELECT organization_id INTO _c FROM public.teams WHERE id = NEW.assigned_team_id;
    IF _c IS NULL THEN RAISE EXCEPTION 'conversations_same_org: team % not found', NEW.assigned_team_id; END IF;
    IF _c <> NEW.organization_id THEN RAISE EXCEPTION 'conversations_same_org: team.org % <> conv.org %', _c, NEW.organization_id; END IF;
  END IF;
  IF NEW.assigned_user_id IS NOT NULL THEN
    IF NOT public.is_org_member(NEW.organization_id, NEW.assigned_user_id) THEN
      RAISE EXCEPTION 'conversations_same_org: assigned_user % is not a member of org %',
        NEW.assigned_user_id, NEW.organization_id;
    END IF;
  END IF;
  RETURN NEW;
END $$;