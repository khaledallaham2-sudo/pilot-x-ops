
-- 1. Portal settings ---------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.portal_settings (
  organization_id UUID PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT false,
  portal_name TEXT,
  logo_url TEXT,
  brand_color TEXT,
  welcome_message TEXT DEFAULT 'How can we help you today?',
  support_description TEXT,
  support_email_display TEXT,
  kb_enabled BOOLEAN NOT NULL DEFAULT true,
  conversations_enabled BOOLEAN NOT NULL DEFAULT true,
  tickets_enabled BOOLEAN NOT NULL DEFAULT true,
  new_request_enabled BOOLEAN NOT NULL DEFAULT true,
  ai_assistant_enabled BOOLEAN NOT NULL DEFAULT false,
  ai_assistant_public BOOLEAN NOT NULL DEFAULT false,
  allow_public_indexing BOOLEAN NOT NULL DEFAULT true,
  require_auth_private BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE ON public.portal_settings TO authenticated;
GRANT ALL ON public.portal_settings TO service_role;

ALTER TABLE public.portal_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "portal_settings member read" ON public.portal_settings
  FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id, auth.uid()));

CREATE POLICY "portal_settings admin write" ON public.portal_settings
  FOR ALL TO authenticated
  USING (public.has_org_role(organization_id, auth.uid(), ARRAY['owner','admin']::member_role[]))
  WITH CHECK (public.has_org_role(organization_id, auth.uid(), ARRAY['owner','admin']::member_role[]));

CREATE TRIGGER portal_settings_set_updated_at
  BEFORE UPDATE ON public.portal_settings
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- 2. Portal rate limits ------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.portal_rate_limits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  bucket_key TEXT NOT NULL,        -- e.g. email hash, session id, ip hash
  bucket_kind TEXT NOT NULL,       -- magic_link_request | magic_link_verify | ai_ask | reply | support_request
  window_start TIMESTAMPTZ NOT NULL,
  count INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS portal_rate_limits_uniq
  ON public.portal_rate_limits (bucket_kind, bucket_key, window_start);

GRANT ALL ON public.portal_rate_limits TO service_role;

ALTER TABLE public.portal_rate_limits ENABLE ROW LEVEL SECURITY;
-- No policies: service-role only.

CREATE OR REPLACE FUNCTION public.portal_rate_limit_consume(
  _org UUID,
  _bucket_key TEXT,
  _kind TEXT,
  _window_seconds INT DEFAULT 60
) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _ws TIMESTAMPTZ; _new_count INT;
BEGIN
  IF _kind NOT IN ('magic_link_request','magic_link_verify','ai_ask','reply','support_request','portal_visit') THEN
    RAISE EXCEPTION 'invalid bucket_kind';
  END IF;
  _ws := date_trunc('second', now() - (extract(epoch FROM now())::int % _window_seconds) * interval '1 second');
  INSERT INTO public.portal_rate_limits (organization_id, bucket_key, bucket_kind, window_start, count)
  VALUES (_org, _bucket_key, _kind, _ws, 1)
  ON CONFLICT (bucket_kind, bucket_key, window_start)
  DO UPDATE SET count = public.portal_rate_limits.count + 1
  RETURNING count INTO _new_count;
  RETURN _new_count;
END $$;
REVOKE EXECUTE ON FUNCTION public.portal_rate_limit_consume(UUID, TEXT, TEXT, INT) FROM PUBLIC, anon, authenticated;

-- 3. Portal events (analytics) ----------------------------------------------
CREATE TABLE IF NOT EXISTS public.portal_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL,   -- visit | kb_search | kb_view | support_request | ai_ask | ai_deflected | ai_escalated | login
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS portal_events_org_time_idx ON public.portal_events (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS portal_events_type_idx ON public.portal_events (organization_id, event_type, created_at DESC);

GRANT SELECT ON public.portal_events TO authenticated;
GRANT ALL ON public.portal_events TO service_role;

ALTER TABLE public.portal_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "portal_events member read" ON public.portal_events
  FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id, auth.uid()));

-- 4. Ticket comment visibility ----------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='ticket_comments' AND column_name='visibility'
  ) THEN
    ALTER TABLE public.ticket_comments
      ADD COLUMN visibility TEXT NOT NULL DEFAULT 'internal'
        CHECK (visibility IN ('internal','customer'));
    -- Backfill: existing rows keep the default 'internal' — never leak historical comments.
    UPDATE public.ticket_comments SET visibility = 'internal' WHERE visibility IS NULL;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS ticket_comments_visibility_idx
  ON public.ticket_comments (ticket_id, visibility, created_at);

-- 5. Public portal resolver (anon-safe branding lookup) ---------------------
CREATE OR REPLACE FUNCTION public.portal_resolve_public(_slug TEXT)
RETURNS TABLE(
  organization_id UUID,
  organization_name TEXT,
  slug TEXT,
  enabled BOOLEAN,
  portal_name TEXT,
  logo_url TEXT,
  brand_color TEXT,
  welcome_message TEXT,
  support_description TEXT,
  support_email_display TEXT,
  kb_enabled BOOLEAN,
  conversations_enabled BOOLEAN,
  tickets_enabled BOOLEAN,
  new_request_enabled BOOLEAN,
  ai_assistant_enabled BOOLEAN,
  ai_assistant_public BOOLEAN,
  allow_public_indexing BOOLEAN
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT
    o.id,
    o.name,
    o.slug,
    COALESCE(ps.enabled, false),
    COALESCE(ps.portal_name, o.name),
    COALESCE(ps.logo_url, o.logo_url),
    COALESCE(ps.brand_color, o.brand_color),
    COALESCE(ps.welcome_message, 'How can we help you today?'),
    ps.support_description,
    ps.support_email_display,
    COALESCE(ps.kb_enabled, true),
    COALESCE(ps.conversations_enabled, true),
    COALESCE(ps.tickets_enabled, true),
    COALESCE(ps.new_request_enabled, true),
    COALESCE(ps.ai_assistant_enabled, false),
    COALESCE(ps.ai_assistant_public, false),
    COALESCE(ps.allow_public_indexing, true)
  FROM public.organizations o
  LEFT JOIN public.portal_settings ps ON ps.organization_id = o.id
  WHERE lower(o.slug) = lower(_slug)
  LIMIT 1;
$$;
REVOKE EXECUTE ON FUNCTION public.portal_resolve_public(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.portal_resolve_public(TEXT) TO anon, authenticated, service_role;

-- 6. Slug for knowledge articles: ensure a lookup index ---------------------
CREATE INDEX IF NOT EXISTS knowledge_articles_org_slug_idx
  ON public.knowledge_articles (organization_id, slug)
  WHERE slug IS NOT NULL;

-- Full-text search index on published public articles
CREATE INDEX IF NOT EXISTS knowledge_articles_fts_idx
  ON public.knowledge_articles
  USING GIN (to_tsvector('english', coalesce(title,'') || ' ' || coalesce(excerpt,'') || ' ' || coalesce(body,'')))
  WHERE status = 'published' AND visibility = 'public';
