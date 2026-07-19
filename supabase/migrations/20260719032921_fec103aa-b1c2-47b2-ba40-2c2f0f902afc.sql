-- ===== Part 1: Security remediation (widget secrets, rate limiting, AI locks, tenant integrity, realtime) =====
CREATE TABLE IF NOT EXISTS public.widget_signing_secrets (
  channel_account_id UUID PRIMARY KEY REFERENCES public.channel_accounts(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  secret TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  rotated_at TIMESTAMPTZ,
  rotated_from TEXT
);
CREATE INDEX IF NOT EXISTS widget_signing_secrets_org_idx ON public.widget_signing_secrets(organization_id);
GRANT ALL ON public.widget_signing_secrets TO service_role;
ALTER TABLE public.widget_signing_secrets ENABLE ROW LEVEL SECURITY;

INSERT INTO public.widget_signing_secrets (channel_account_id, organization_id, secret)
SELECT ca.id, ca.organization_id, encode(gen_random_bytes(32), 'hex')
FROM public.channel_accounts ca
WHERE ca.channel = 'live_chat'
  AND NOT EXISTS (SELECT 1 FROM public.widget_signing_secrets s WHERE s.channel_account_id = ca.id);

CREATE TABLE IF NOT EXISTS public.visitor_message_rate_limits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  visitor_session_id UUID NOT NULL REFERENCES public.visitor_sessions(id) ON DELETE CASCADE,
  bucket_kind TEXT NOT NULL CHECK (bucket_kind IN ('visitor_message','session_create','ai_trigger')),
  window_start TIMESTAMPTZ NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  UNIQUE (visitor_session_id, bucket_kind, window_start)
);
CREATE INDEX IF NOT EXISTS vrl_window_idx ON public.visitor_message_rate_limits(window_start);
CREATE INDEX IF NOT EXISTS vrl_org_idx ON public.visitor_message_rate_limits(organization_id, window_start);
GRANT ALL ON public.visitor_message_rate_limits TO service_role;
ALTER TABLE public.visitor_message_rate_limits ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.visitor_rate_limit_consume(
  _org UUID, _visitor_session UUID, _kind TEXT, _window_seconds INT DEFAULT 30
) RETURNS INT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _ws TIMESTAMPTZ; _new_count INT;
BEGIN
  IF _kind NOT IN ('visitor_message','session_create','ai_trigger') THEN
    RAISE EXCEPTION 'invalid bucket_kind';
  END IF;
  _ws := date_trunc('second', now() - (extract(epoch FROM now())::int % _window_seconds) * interval '1 second');
  INSERT INTO public.visitor_message_rate_limits (organization_id, visitor_session_id, bucket_kind, window_start, count)
  VALUES (_org, _visitor_session, _kind, _ws, 1)
  ON CONFLICT (visitor_session_id, bucket_kind, window_start)
  DO UPDATE SET count = public.visitor_message_rate_limits.count + 1
  RETURNING count INTO _new_count;
  RETURN _new_count;
END $$;
REVOKE EXECUTE ON FUNCTION public.visitor_rate_limit_consume(UUID, UUID, TEXT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.visitor_rate_limit_consume(UUID, UUID, TEXT, INT) TO service_role;

CREATE TABLE IF NOT EXISTS public.ai_response_locks (
  source_message_id UUID PRIMARY KEY REFERENCES public.messages(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'in_flight' CHECK (status IN ('in_flight','completed','failed')),
  ai_interaction_id UUID REFERENCES public.ai_interactions(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS ai_response_locks_conv_idx ON public.ai_response_locks(conversation_id);
CREATE INDEX IF NOT EXISTS ai_response_locks_org_idx ON public.ai_response_locks(organization_id, created_at);
GRANT ALL ON public.ai_response_locks TO service_role;
ALTER TABLE public.ai_response_locks ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname='public' AND tablename='tickets' AND indexdef ILIKE '%UNIQUE%number%'
  ) THEN
    CREATE UNIQUE INDEX tickets_number_uniq ON public.tickets(number);
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'conversations_visitor_id_fkey'
  ) THEN
    ALTER TABLE public.conversations
      ADD CONSTRAINT conversations_visitor_id_fkey
      FOREIGN KEY (visitor_id) REFERENCES public.chat_visitors(id) ON DELETE SET NULL;
  END IF;
END $$;

DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TRIGGER widget_signing_secrets_set_updated_at BEFORE UPDATE ON public.widget_signing_secrets
    FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ===== Part 2: Tenant-integrity triggers + SECURITY DEFINER search_path hardening =====
CREATE OR REPLACE FUNCTION public.tg_messages_org_consistent()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _conv_org UUID;
BEGIN
  SELECT organization_id INTO _conv_org FROM public.conversations WHERE id = NEW.conversation_id;
  IF _conv_org IS NULL THEN
    RAISE EXCEPTION 'messages_org_consistent: conversation % not found', NEW.conversation_id;
  END IF;
  IF _conv_org <> NEW.organization_id THEN
    RAISE EXCEPTION 'messages_org_consistent: message.org % <> conversation.org %',
      NEW.organization_id, _conv_org;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.tg_messages_org_consistent() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS messages_org_consistent ON public.messages;
CREATE TRIGGER messages_org_consistent
  BEFORE INSERT OR UPDATE OF organization_id, conversation_id ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.tg_messages_org_consistent();

CREATE OR REPLACE FUNCTION public.tg_conversations_same_org()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _c UUID;
BEGIN
  IF NEW.customer_id IS NOT NULL THEN
    SELECT organization_id INTO _c FROM public.customers WHERE id = NEW.customer_id;
    IF _c IS NULL THEN RAISE EXCEPTION 'conversations_same_org: customer % not found', NEW.customer_id; END IF;
    IF _c <> NEW.organization_id THEN RAISE EXCEPTION 'conversations_same_org: customer.org % <> conv.org %', _c, NEW.organization_id; END IF;
  END IF;
  IF NEW.company_id IS NOT NULL THEN
    SELECT organization_id INTO _c FROM public.companies WHERE id = NEW.company_id;
    IF _c IS NULL THEN RAISE EXCEPTION 'conversations_same_org: company % not found', NEW.company_id; END IF;
    IF _c <> NEW.organization_id THEN RAISE EXCEPTION 'conversations_same_org: company.org % <> conv.org %', _c, NEW.organization_id; END IF;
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
REVOKE EXECUTE ON FUNCTION public.tg_conversations_same_org() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS conversations_same_org ON public.conversations;
CREATE TRIGGER conversations_same_org
  BEFORE INSERT OR UPDATE ON public.conversations
  FOR EACH ROW EXECUTE FUNCTION public.tg_conversations_same_org();

CREATE OR REPLACE FUNCTION public.tg_entity_tags_tag_same_org()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _t UUID;
BEGIN
  SELECT organization_id INTO _t FROM public.tags WHERE id = NEW.tag_id;
  IF _t IS NULL THEN RAISE EXCEPTION 'entity_tags_same_org: tag % not found', NEW.tag_id; END IF;
  IF _t <> NEW.organization_id THEN RAISE EXCEPTION 'entity_tags_same_org: tag.org % <> row.org %', _t, NEW.organization_id; END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.tg_entity_tags_tag_same_org() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS entity_tags_tag_same_org ON public.entity_tags;
CREATE TRIGGER entity_tags_tag_same_org
  BEFORE INSERT OR UPDATE ON public.entity_tags
  FOR EACH ROW EXECUTE FUNCTION public.tg_entity_tags_tag_same_org();

CREATE OR REPLACE FUNCTION public.tg_tickets_same_org()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _c UUID;
BEGIN
  IF NEW.customer_id IS NOT NULL THEN
    SELECT organization_id INTO _c FROM public.customers WHERE id = NEW.customer_id;
    IF _c IS NULL THEN RAISE EXCEPTION 'tickets_same_org: customer % not found', NEW.customer_id; END IF;
    IF _c <> NEW.organization_id THEN RAISE EXCEPTION 'tickets_same_org: customer.org <> ticket.org'; END IF;
  END IF;
  IF NEW.company_id IS NOT NULL THEN
    SELECT organization_id INTO _c FROM public.companies WHERE id = NEW.company_id;
    IF _c IS NULL THEN RAISE EXCEPTION 'tickets_same_org: company % not found', NEW.company_id; END IF;
    IF _c <> NEW.organization_id THEN RAISE EXCEPTION 'tickets_same_org: company.org <> ticket.org'; END IF;
  END IF;
  IF NEW.conversation_id IS NOT NULL THEN
    SELECT organization_id INTO _c FROM public.conversations WHERE id = NEW.conversation_id;
    IF _c IS NULL THEN RAISE EXCEPTION 'tickets_same_org: conversation % not found', NEW.conversation_id; END IF;
    IF _c <> NEW.organization_id THEN RAISE EXCEPTION 'tickets_same_org: conversation.org <> ticket.org'; END IF;
  END IF;
  IF NEW.assigned_team_id IS NOT NULL THEN
    SELECT organization_id INTO _c FROM public.teams WHERE id = NEW.assigned_team_id;
    IF _c IS NULL THEN RAISE EXCEPTION 'tickets_same_org: team % not found', NEW.assigned_team_id; END IF;
    IF _c <> NEW.organization_id THEN RAISE EXCEPTION 'tickets_same_org: team.org <> ticket.org'; END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.tg_tickets_same_org() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS tickets_same_org ON public.tickets;
CREATE TRIGGER tickets_same_org
  BEFORE INSERT OR UPDATE ON public.tickets
  FOR EACH ROW EXECUTE FUNCTION public.tg_tickets_same_org();

CREATE OR REPLACE FUNCTION public.tg_messages_author_same_org()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.author_user_id IS NOT NULL THEN
    IF NOT public.is_org_member(NEW.organization_id, NEW.author_user_id) THEN
      RAISE EXCEPTION 'messages_author_same_org: author % is not a member of org %',
        NEW.author_user_id, NEW.organization_id;
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.tg_messages_author_same_org() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS messages_author_same_org ON public.messages;
CREATE TRIGGER messages_author_same_org
  BEFORE INSERT OR UPDATE OF author_user_id, organization_id ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.tg_messages_author_same_org();

ALTER FUNCTION public.is_org_member(UUID, UUID) SET search_path = public;
ALTER FUNCTION public.org_role(UUID, UUID) SET search_path = public;
ALTER FUNCTION public.has_org_role(UUID, UUID, public.member_role[]) SET search_path = public;
ALTER FUNCTION public.my_org_ids() SET search_path = public;
ALTER FUNCTION public.tg_set_updated_at() SET search_path = public;
ALTER FUNCTION public.handle_new_user() SET search_path = public;
ALTER FUNCTION public.create_organization(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) SET search_path = public;
ALTER FUNCTION public.tg_message_after_insert() SET search_path = public;
ALTER FUNCTION public.tg_organizations_ensure_slug() SET search_path = public;
ALTER FUNCTION public.match_knowledge_chunks(UUID, UUID, vector, INT) SET search_path = public;
ALTER FUNCTION public.can_manage_ai(UUID, UUID) SET search_path = public;
ALTER FUNCTION public.resolve_email_channel(TEXT) SET search_path = public;