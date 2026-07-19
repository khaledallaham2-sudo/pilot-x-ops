-- =====================================================================
-- OpsPilot security remediation (Part 2):
--   - Tenant-integrity triggers (cross-org FK validation)
--   - SECURITY DEFINER search_path hardening
--   - message.organization_id ↔ conversation.organization_id consistency
-- =====================================================================

-- =========================================================================
-- 1. message.organization_id must match conversation.organization_id.
--    FK already guarantees conversation exists; this trigger enforces the org
--    matches (defense against service-role bugs that pass a wrong org_id).
-- =========================================================================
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

-- =========================================================================
-- 2. conversation.customer_id must belong to the same organization.
--    conversation.company_id must belong to the same organization.
--    conversation.ai_agent_id must belong to the same organization.
--    conversation.channel_account_id must belong to the same organization.
--    conversation.assigned_team_id must belong to the same organization.
-- =========================================================================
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

-- =========================================================================
-- 3. entity_tags cross-org guard: tag must belong to the same org as the row.
--    (entity_id is a UUID with no FK; we cannot validate the referenced entity,
--     but we CAN ensure the tag itself belongs to this org.)
-- =========================================================================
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

-- =========================================================================
-- 4. tickets cross-org guards: customer/company/conversation same-org.
-- =========================================================================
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

-- =========================================================================
-- 5. messages.author_user_id must be an active member of the message's org
--    (when set). Prevents attributing messages to users from other tenants.
-- =========================================================================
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

-- =========================================================================
-- 6. SECURITY DEFINER search_path hardening.
--    All existing SECURITY DEFINER functions get explicit search_path = public.
--    (Most already have it; this catches any stragglers and is idempotent.)
-- =========================================================================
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
