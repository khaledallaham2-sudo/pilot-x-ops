-- =====================================================================
-- Stage C: Organization-scoped API keys
-- =====================================================================

-- ---------------------------------------------------------------------
-- Enum
-- ---------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.api_key_status AS ENUM ('active','revoked');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------------------------------------------------------------------
-- Public metadata table
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.api_keys (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name           TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  -- Unique public lookup identifier, e.g. "opk_live_<12-char-id>".
  -- Random secret portion is NEVER stored anywhere.
  key_prefix     TEXT NOT NULL,
  -- Last 4 chars of full key, for UI disambiguation only.
  key_hint       TEXT NOT NULL CHECK (length(key_hint) <= 8),
  scopes         TEXT[] NOT NULL DEFAULT '{}'::text[]
                   CHECK (cardinality(scopes) BETWEEN 1 AND 32),
  status         public.api_key_status NOT NULL DEFAULT 'active',
  created_by     UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at   TIMESTAMPTZ,
  expires_at     TIMESTAMPTZ,
  revoked_at     TIMESTAMPTZ,
  revoked_by     UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT api_keys_prefix_uk UNIQUE (key_prefix)
);

CREATE INDEX IF NOT EXISTS api_keys_org_idx ON public.api_keys(organization_id);
CREATE INDEX IF NOT EXISTS api_keys_org_status_idx
  ON public.api_keys(organization_id, status);

GRANT SELECT ON public.api_keys TO authenticated;
GRANT ALL ON public.api_keys TO service_role;

ALTER TABLE public.api_keys ENABLE ROW LEVEL SECURITY;

-- Only org members with elevated roles may see key metadata.
CREATE POLICY api_keys_select ON public.api_keys FOR SELECT TO authenticated
  USING (public.has_org_role(organization_id, auth.uid(),
    ARRAY['owner','admin','manager']::member_role[]));

-- Writes go exclusively through server functions using supabaseAdmin,
-- so authenticated writes stay locked (deny-by-default = no policy).

CREATE TRIGGER trg_api_keys_updated_at BEFORE UPDATE ON public.api_keys
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- ---------------------------------------------------------------------
-- Server-only credential material (hashes only)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.api_key_credentials (
  api_key_id  UUID PRIMARY KEY REFERENCES public.api_keys(id) ON DELETE CASCADE,
  -- HMAC-SHA-256(secret_portion, API_KEY_PEPPER) hex, 64 chars.
  key_hash    TEXT NOT NULL CHECK (length(key_hash) = 64),
  -- Pepper version — allows rotation without breaking existing keys.
  key_version INT NOT NULL DEFAULT 1,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Service-role only: no GRANT to anon or authenticated.
GRANT ALL ON public.api_key_credentials TO service_role;
ALTER TABLE public.api_key_credentials ENABLE ROW LEVEL SECURITY;
-- No policies: RLS-enabled + no policies + no grants = fully locked to
-- anon/authenticated. service_role bypasses RLS.

-- ---------------------------------------------------------------------
-- Auth-failure rate-limit counter (server-only)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.api_key_auth_failures (
  bucket_key    TEXT NOT NULL,
  window_start  TIMESTAMPTZ NOT NULL,
  count         INT NOT NULL DEFAULT 0,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (bucket_key, window_start)
);
GRANT ALL ON public.api_key_auth_failures TO service_role;
ALTER TABLE public.api_key_auth_failures ENABLE ROW LEVEL SECURITY;
-- No policies (locked to anon/authenticated).

CREATE INDEX IF NOT EXISTS api_key_auth_failures_window_idx
  ON public.api_key_auth_failures(window_start);

-- ---------------------------------------------------------------------
-- Max-active-keys per org (limit 50)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_key_active_count(_org UUID)
RETURNS INT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT count(*)::int FROM public.api_keys
   WHERE organization_id = _org AND status = 'active';
$$;
REVOKE ALL ON FUNCTION public.api_key_active_count(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.api_key_active_count(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.tg_api_keys_enforce_max_active()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _n INT;
BEGIN
  IF NEW.status <> 'active' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'active' THEN RETURN NEW; END IF;
  SELECT count(*) INTO _n FROM public.api_keys
   WHERE organization_id = NEW.organization_id AND status = 'active';
  IF _n >= 50 THEN
    RAISE EXCEPTION 'api_keys_max_active: organization % already has 50 active API keys', NEW.organization_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.tg_api_keys_enforce_max_active() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS api_keys_max_active ON public.api_keys;
CREATE TRIGGER api_keys_max_active
  BEFORE INSERT OR UPDATE OF status ON public.api_keys
  FOR EACH ROW EXECUTE FUNCTION public.tg_api_keys_enforce_max_active();

-- ---------------------------------------------------------------------
-- Throttled last-used update (service-role only)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_key_touch_last_used(_id UUID)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- Skip writes when we already updated within the last 60s: cuts write
  -- amplification on hot keys without losing observability.
  UPDATE public.api_keys
     SET last_used_at = now()
   WHERE id = _id
     AND (last_used_at IS NULL OR last_used_at < now() - interval '60 seconds');
END $$;
REVOKE ALL ON FUNCTION public.api_key_touch_last_used(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_key_touch_last_used(UUID) TO service_role;

-- ---------------------------------------------------------------------
-- Auth-failure rate limiter (service-role only)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.api_key_auth_failure_bump(_bucket TEXT, _window_seconds INT DEFAULT 60)
RETURNS INT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _ws TIMESTAMPTZ; _n INT;
BEGIN
  IF _bucket IS NULL OR length(_bucket) = 0 OR length(_bucket) > 128 THEN
    RAISE EXCEPTION 'invalid bucket';
  END IF;
  _ws := date_trunc('second', now() - (extract(epoch FROM now())::int % _window_seconds) * interval '1 second');
  INSERT INTO public.api_key_auth_failures (bucket_key, window_start, count)
  VALUES (_bucket, _ws, 1)
  ON CONFLICT (bucket_key, window_start)
    DO UPDATE SET count = public.api_key_auth_failures.count + 1
  RETURNING count INTO _n;
  RETURN _n;
END $$;
REVOKE ALL ON FUNCTION public.api_key_auth_failure_bump(TEXT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_key_auth_failure_bump(TEXT, INT) TO service_role;

-- Housekeeping: prune old rate-limit rows nightly-ish.
CREATE OR REPLACE FUNCTION public.api_key_auth_failures_prune()
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  DELETE FROM public.api_key_auth_failures WHERE window_start < now() - interval '2 hours';
$$;
REVOKE ALL ON FUNCTION public.api_key_auth_failures_prune() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_key_auth_failures_prune() TO service_role;
