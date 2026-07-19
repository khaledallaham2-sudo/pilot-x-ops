
-- =====================================================================
-- Phase 1: Omnichannel foundation
-- =====================================================================

-- 1. Extend conversation_channel enum with new values (keep existing for back-compat)
ALTER TYPE public.conversation_channel ADD VALUE IF NOT EXISTS 'live_chat';
ALTER TYPE public.conversation_channel ADD VALUE IF NOT EXISTS 'customer_portal';
ALTER TYPE public.conversation_channel ADD VALUE IF NOT EXISTS 'whatsapp';
ALTER TYPE public.conversation_channel ADD VALUE IF NOT EXISTS 'instagram';
ALTER TYPE public.conversation_channel ADD VALUE IF NOT EXISTS 'messenger';
ALTER TYPE public.conversation_channel ADD VALUE IF NOT EXISTS 'voice';

-- 2. New enums
DO $$ BEGIN
  CREATE TYPE public.channel_account_status AS ENUM ('draft','verification_required','active','needs_attention','disabled','disconnected');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.message_delivery_status AS ENUM ('pending','queued','sent','delivered','failed','bounced','received');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.knowledge_visibility AS ENUM ('internal','public');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.knowledge_article_status AS ENUM ('draft','published','archived');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 3. channel_accounts (per-org integration instances: an email inbox, a chat widget, portal, etc.)
CREATE TABLE IF NOT EXISTS public.channel_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  channel public.conversation_channel NOT NULL,
  name TEXT NOT NULL,
  status public.channel_account_status NOT NULL DEFAULT 'draft',
  -- Non-secret display/config only. Never store provider secrets here.
  configuration JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- Default routing / behavior when this channel receives a message
  default_team_id UUID REFERENCES public.teams(id) ON DELETE SET NULL,
  default_agent_id UUID REFERENCES public.ai_agents(id) ON DELETE SET NULL,
  default_ai_mode public.conversation_mode DEFAULT 'copilot',
  connected_at TIMESTAMPTZ,
  last_sync_at TIMESTAMPTZ,
  last_error TEXT,
  last_error_at TIMESTAMPTZ,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS channel_accounts_org_channel_idx ON public.channel_accounts(organization_id, channel);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.channel_accounts TO authenticated;
GRANT ALL ON public.channel_accounts TO service_role;
ALTER TABLE public.channel_accounts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "channel_accounts read" ON public.channel_accounts FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id, auth.uid()));
CREATE POLICY "channel_accounts write (admin)" ON public.channel_accounts FOR ALL TO authenticated
  USING (public.has_org_role(organization_id, auth.uid(), ARRAY['owner','admin','manager']::member_role[]))
  WITH CHECK (public.has_org_role(organization_id, auth.uid(), ARRAY['owner','admin','manager']::member_role[]));
CREATE TRIGGER channel_accounts_set_updated_at BEFORE UPDATE ON public.channel_accounts
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- 4. email_channel_settings (per channel_account of type=email)
CREATE TABLE IF NOT EXISTS public.email_channel_settings (
  channel_account_id UUID PRIMARY KEY REFERENCES public.channel_accounts(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  support_address TEXT NOT NULL,
  reply_from_name TEXT,
  signature_html TEXT,
  signature_text TEXT,
  -- DNS verification tracking (for custom sending domains)
  sending_domain TEXT,
  domain_verified BOOLEAN NOT NULL DEFAULT false,
  domain_verified_at TIMESTAMPTZ,
  inbound_verified BOOLEAN NOT NULL DEFAULT false,
  inbound_verified_at TIMESTAMPTZ,
  provider TEXT NOT NULL DEFAULT 'resend',
  provider_domain_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS email_channel_support_addr_uniq ON public.email_channel_settings(lower(support_address));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.email_channel_settings TO authenticated;
GRANT ALL ON public.email_channel_settings TO service_role;
ALTER TABLE public.email_channel_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "email_channel_settings admin" ON public.email_channel_settings FOR ALL TO authenticated
  USING (public.has_org_role(organization_id, auth.uid(), ARRAY['owner','admin','manager']::member_role[]))
  WITH CHECK (public.has_org_role(organization_id, auth.uid(), ARRAY['owner','admin','manager']::member_role[]));
CREATE TRIGGER email_channel_settings_set_updated_at BEFORE UPDATE ON public.email_channel_settings
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- 5. chat_widget_settings (per channel_account of type=live_chat)
CREATE TABLE IF NOT EXISTS public.chat_widget_settings (
  channel_account_id UUID PRIMARY KEY REFERENCES public.channel_accounts(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  public_key TEXT NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(18),'hex'),
  enabled BOOLEAN NOT NULL DEFAULT true,
  brand_color TEXT DEFAULT '#0F172A',
  logo_url TEXT,
  launcher_position TEXT NOT NULL DEFAULT 'bottom-right' CHECK (launcher_position IN ('bottom-right','bottom-left')),
  welcome_title TEXT DEFAULT 'Hi there 👋',
  welcome_message TEXT DEFAULT 'How can we help you today?',
  offline_message TEXT DEFAULT 'We''re currently offline. Leave us a message and we''ll reply by email.',
  require_email BOOLEAN NOT NULL DEFAULT true,
  require_name BOOLEAN NOT NULL DEFAULT true,
  allowed_domains TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  csat_enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_widget_settings TO authenticated;
GRANT ALL ON public.chat_widget_settings TO service_role;
ALTER TABLE public.chat_widget_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "chat_widget_settings read" ON public.chat_widget_settings FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id, auth.uid()));
CREATE POLICY "chat_widget_settings admin" ON public.chat_widget_settings FOR ALL TO authenticated
  USING (public.has_org_role(organization_id, auth.uid(), ARRAY['owner','admin','manager']::member_role[]))
  WITH CHECK (public.has_org_role(organization_id, auth.uid(), ARRAY['owner','admin','manager']::member_role[]));
CREATE TRIGGER chat_widget_settings_set_updated_at BEFORE UPDATE ON public.chat_widget_settings
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- 6. business_hours
CREATE TABLE IF NOT EXISTS public.business_hours (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  channel_account_id UUID REFERENCES public.channel_accounts(id) ON DELETE CASCADE,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  -- schedule: array of 7 objects [{day:0..6, enabled, start:"09:00", end:"17:00"}]
  schedule JSONB NOT NULL DEFAULT '[]'::jsonb,
  after_hours_behavior TEXT NOT NULL DEFAULT 'ai_continues' CHECK (after_hours_behavior IN ('ai_continues','offline_form','ticket','notify_later')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS business_hours_org_channel_uniq
  ON public.business_hours(organization_id, COALESCE(channel_account_id, '00000000-0000-0000-0000-000000000000'::uuid));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.business_hours TO authenticated;
GRANT ALL ON public.business_hours TO service_role;
ALTER TABLE public.business_hours ENABLE ROW LEVEL SECURITY;
CREATE POLICY "business_hours read" ON public.business_hours FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id, auth.uid()));
CREATE POLICY "business_hours admin" ON public.business_hours FOR ALL TO authenticated
  USING (public.has_org_role(organization_id, auth.uid(), ARRAY['owner','admin','manager']::member_role[]))
  WITH CHECK (public.has_org_role(organization_id, auth.uid(), ARRAY['owner','admin','manager']::member_role[]));
CREATE TRIGGER business_hours_set_updated_at BEFORE UPDATE ON public.business_hours
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- 7. routing_rules
CREATE TABLE IF NOT EXISTS public.routing_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  priority INTEGER NOT NULL DEFAULT 100,
  enabled BOOLEAN NOT NULL DEFAULT true,
  -- Condition: {"channel":"email","recipient_contains":"billing"} etc.
  conditions JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- Action: {"assign_team_id":"...","priority":"high","tags":["vip"]}
  actions JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.routing_rules TO authenticated;
GRANT ALL ON public.routing_rules TO service_role;
ALTER TABLE public.routing_rules ENABLE ROW LEVEL SECURITY;
CREATE POLICY "routing_rules admin" ON public.routing_rules FOR ALL TO authenticated
  USING (public.has_org_role(organization_id, auth.uid(), ARRAY['owner','admin','manager']::member_role[]))
  WITH CHECK (public.has_org_role(organization_id, auth.uid(), ARRAY['owner','admin','manager']::member_role[]));
CREATE TRIGGER routing_rules_set_updated_at BEFORE UPDATE ON public.routing_rules
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- 8. Extend conversations with channel plumbing
ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS channel_account_id UUID REFERENCES public.channel_accounts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS external_thread_id TEXT,
  ADD COLUMN IF NOT EXISTS page_url TEXT,
  ADD COLUMN IF NOT EXISTS referrer TEXT,
  ADD COLUMN IF NOT EXISTS visitor_id UUID;
CREATE INDEX IF NOT EXISTS conversations_channel_account_idx ON public.conversations(channel_account_id);
CREATE INDEX IF NOT EXISTS conversations_external_thread_idx ON public.conversations(organization_id, external_thread_id);

-- 9. Extend messages with delivery + email metadata
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS delivery_status public.message_delivery_status NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS provider_message_id TEXT,
  ADD COLUMN IF NOT EXISTS in_reply_to TEXT,
  ADD COLUMN IF NOT EXISTS error_detail TEXT,
  ADD COLUMN IF NOT EXISTS html_body TEXT,
  ADD COLUMN IF NOT EXISTS subject TEXT,
  ADD COLUMN IF NOT EXISTS from_address TEXT,
  ADD COLUMN IF NOT EXISTS to_addresses TEXT[],
  ADD COLUMN IF NOT EXISTS cc_addresses TEXT[],
  ADD COLUMN IF NOT EXISTS attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS messages_provider_message_id_idx ON public.messages(organization_id, provider_message_id);
CREATE INDEX IF NOT EXISTS messages_in_reply_to_idx ON public.messages(organization_id, in_reply_to);

-- 10. Extend knowledge_articles with visibility + status
ALTER TABLE public.knowledge_articles
  ADD COLUMN IF NOT EXISTS visibility public.knowledge_visibility NOT NULL DEFAULT 'internal',
  ADD COLUMN IF NOT EXISTS status public.knowledge_article_status NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS slug TEXT,
  ADD COLUMN IF NOT EXISTS excerpt TEXT;
CREATE INDEX IF NOT EXISTS knowledge_articles_public_idx ON public.knowledge_articles(organization_id, visibility, status);
-- Allow anon SELECT of published public articles only
CREATE POLICY "knowledge_articles public read" ON public.knowledge_articles FOR SELECT TO anon
  USING (visibility = 'public' AND status = 'published');
GRANT SELECT ON public.knowledge_articles TO anon;

-- 11. chat_visitors (anonymous or semi-identified website visitors)
CREATE TABLE IF NOT EXISTS public.chat_visitors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  channel_account_id UUID NOT NULL REFERENCES public.channel_accounts(id) ON DELETE CASCADE,
  customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
  email TEXT,
  name TEXT,
  user_agent TEXT,
  ip_hash TEXT,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS chat_visitors_org_idx ON public.chat_visitors(organization_id);
CREATE INDEX IF NOT EXISTS chat_visitors_email_idx ON public.chat_visitors(organization_id, lower(email));
GRANT SELECT ON public.chat_visitors TO authenticated;
GRANT ALL ON public.chat_visitors TO service_role;
ALTER TABLE public.chat_visitors ENABLE ROW LEVEL SECURITY;
CREATE POLICY "chat_visitors org read" ON public.chat_visitors FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id, auth.uid()));

-- 12. visitor_sessions (opaque token-bound sessions; server-only)
CREATE TABLE IF NOT EXISTS public.visitor_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visitor_id UUID NOT NULL REFERENCES public.chat_visitors(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  channel_account_id UUID NOT NULL REFERENCES public.channel_accounts(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES public.conversations(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '30 days'),
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS visitor_sessions_conv_idx ON public.visitor_sessions(conversation_id);
GRANT ALL ON public.visitor_sessions TO service_role;
ALTER TABLE public.visitor_sessions ENABLE ROW LEVEL SECURITY;
-- No policy for anon/authenticated: server-only via service role

-- 13. portal_sessions (customer portal magic-link sessions)
CREATE TABLE IF NOT EXISTS public.portal_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  purpose TEXT NOT NULL DEFAULT 'session' CHECK (purpose IN ('magic_link','session')),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_ip_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS portal_sessions_customer_idx ON public.portal_sessions(customer_id);
GRANT ALL ON public.portal_sessions TO service_role;
ALTER TABLE public.portal_sessions ENABLE ROW LEVEL SECURITY;
-- Server-only: no anon/authenticated policies

-- 14. attachments (unified inbound + outbound attachment metadata)
CREATE TABLE IF NOT EXISTS public.message_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  message_id UUID REFERENCES public.messages(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES public.conversations(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  content_type TEXT,
  size_bytes BIGINT,
  storage_path TEXT,
  provider_url TEXT,
  checksum TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS message_attachments_msg_idx ON public.message_attachments(message_id);
CREATE INDEX IF NOT EXISTS message_attachments_conv_idx ON public.message_attachments(conversation_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.message_attachments TO authenticated;
GRANT ALL ON public.message_attachments TO service_role;
ALTER TABLE public.message_attachments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "message_attachments org access" ON public.message_attachments FOR ALL TO authenticated
  USING (public.is_org_member(organization_id, auth.uid()))
  WITH CHECK (public.is_org_member(organization_id, auth.uid()));

-- 15. inbound_email_events (idempotency ledger for inbound webhooks)
CREATE TABLE IF NOT EXISTS public.inbound_email_events (
  provider_event_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  channel_account_id UUID REFERENCES public.channel_accounts(id) ON DELETE SET NULL,
  message_id UUID REFERENCES public.messages(id) ON DELETE SET NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  raw_headers JSONB
);
GRANT ALL ON public.inbound_email_events TO service_role;
ALTER TABLE public.inbound_email_events ENABLE ROW LEVEL SECURITY;
-- Server-only

-- 16. Enable realtime for messages + conversations (idempotent)
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.conversations;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 17. Helper: resolve channel_account by inbound support address (SECURITY DEFINER, service-role only)
CREATE OR REPLACE FUNCTION public.resolve_email_channel(_address TEXT)
RETURNS TABLE (channel_account_id UUID, organization_id UUID)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT ca.id, ca.organization_id
  FROM public.channel_accounts ca
  JOIN public.email_channel_settings es ON es.channel_account_id = ca.id
  WHERE lower(es.support_address) = lower(_address)
    AND ca.status IN ('active','needs_attention')
  LIMIT 1;
$$;
REVOKE EXECUTE ON FUNCTION public.resolve_email_channel(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_email_channel(TEXT) TO service_role;
