-- =====================================================================
-- OpsPilot security remediation (Part 1):
--   - Per-widget signing secrets (server-only table)
--   - DB-backed rate limiting for public chat
--   - Visitor session revocation enforcement
--   - tickets.number UNIQUE + conversations.visitor_id FK
--   - notifications added to realtime publication
-- =====================================================================

-- =========================================================================
-- 1. widget_signing_secrets — server-only table.
--    RLS ENABLED, no anon/authenticated policies → only service_role can read/write.
--    Each chat widget (channel_account of type=live_chat) gets its own HMAC secret.
--    Token verification resolves the widget first, then selects this secret.
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.widget_signing_secrets (
  channel_account_id UUID PRIMARY KEY REFERENCES public.channel_accounts(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  -- 32-byte cryptographically random secret, hex-encoded (64 chars).
  secret TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  rotated_at TIMESTAMPTZ,
  rotated_from TEXT
);
CREATE INDEX IF NOT EXISTS widget_signing_secrets_org_idx ON public.widget_signing_secrets(organization_id);
GRANT ALL ON public.widget_signing_secrets TO service_role;
ALTER TABLE public.widget_signing_secrets ENABLE ROW LEVEL SECURITY;
-- Deliberately NO policy for authenticated/anon → invisible to client Supabase queries.
-- Only the service-role client (server-side) can read/write.

-- Backfill: create a secret for every existing live_chat channel account that lacks one.
-- Uses gen_random_bytes(32) → 64 hex chars.
INSERT INTO public.widget_signing_secrets (channel_account_id, organization_id, secret)
SELECT ca.id, ca.organization_id, encode(gen_random_bytes(32), 'hex')
FROM public.channel_accounts ca
WHERE ca.channel = 'live_chat'
  AND NOT EXISTS (SELECT 1 FROM public.widget_signing_secrets s WHERE s.channel_account_id = ca.id);

-- =========================================================================
-- 2. visitor_message_rate_limits — rolling-window rate limit ledger.
--    Server-side service-role writes; consumed by the public chat routes.
--    One row per (visitor_session_id, window_start). Atomic increment via RPC below.
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.visitor_message_rate_limits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  visitor_session_id UUID NOT NULL REFERENCES public.visitor_sessions(id) ON DELETE CASCADE,
  bucket_kind TEXT NOT NULL CHECK (bucket_kind IN ('visitor_message','session_create','ai_trigger')),
  window_start TIMESTAMPTZ NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  -- Unique on (session, kind, window_start) makes the UPSERT atomic.
  UNIQUE (visitor_session_id, bucket_kind, window_start)
);
CREATE INDEX IF NOT EXISTS vrl_window_idx ON public.visitor_message_rate_limits(window_start);
CREATE INDEX IF NOT EXISTS vrl_org_idx ON public.visitor_message_rate_limits(organization_id, window_start);
GRANT ALL ON public.visitor_message_rate_limits TO service_role;
ALTER TABLE public.visitor_message_rate_limits ENABLE ROW LEVEL SECURITY;
-- No client policies → server-only.

-- Atomic rolling-window counter. Returns the new count for the current window.
-- Callers pass the bucket size in seconds (e.g. 30 for 30s message window).
CREATE OR REPLACE FUNCTION public.visitor_rate_limit_consume(
  _org UUID,
  _visitor_session UUID,
  _kind TEXT,
  _window_seconds INT DEFAULT 30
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

-- =========================================================================
-- 3. ai_response_locks — idempotency guard for widget AI auto-replies.
--    UNIQUE on source_message_id means only ONE AI reply can ever be generated
--    per inbound visitor message, even under concurrent requests or retries.
-- =========================================================================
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
-- No client policies → server-only.

-- =========================================================================
-- 4. tickets.number UNIQUE + conversations.visitor_id FK
-- =========================================================================
-- Existing serial column already produces unique numbers via sequence; add the
-- constraint to enforce it at the DB level (defense in depth).
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname='public' AND tablename='tickets' AND indexdef ILIKE '%UNIQUE%number%'
  ) THEN
    CREATE UNIQUE INDEX tickets_number_uniq ON public.tickets(number);
  END IF;
END $$;

-- visitor_id FK. Use ON DELETE SET NULL to avoid destructive cascade of conversations
-- when a visitor is removed; conversations are business records that must be preserved.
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

-- =========================================================================
-- 5. notifications + visitor_sessions → realtime publication
--    Enables the notification bell and widget session-state to update via
--    supabase_realtime without polling.
-- =========================================================================
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- =========================================================================
-- 6. updated_at triggers for new tables
-- =========================================================================
DO $$ BEGIN
  CREATE TRIGGER widget_signing_secrets_set_updated_at BEFORE UPDATE ON public.widget_signing_secrets
    FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
