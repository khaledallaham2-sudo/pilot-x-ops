-- ============================================================
-- STAGE D: External API infrastructure (idempotency + rate limits)
-- ============================================================

-- ---- Idempotency store -------------------------------------------------
CREATE TABLE IF NOT EXISTS public.api_idempotency_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  api_key_id UUID NOT NULL REFERENCES public.api_keys(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_fingerprint TEXT NOT NULL,
  response_status INTEGER NOT NULL,
  response_body JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '24 hours'),
  CONSTRAINT api_idempotency_keys_key_len CHECK (length(idempotency_key) BETWEEN 1 AND 200),
  CONSTRAINT api_idempotency_keys_endpoint_len CHECK (length(endpoint) BETWEEN 1 AND 200)
);

CREATE UNIQUE INDEX IF NOT EXISTS api_idempotency_unique
  ON public.api_idempotency_keys (api_key_id, endpoint, idempotency_key);

CREATE INDEX IF NOT EXISTS api_idempotency_expiry
  ON public.api_idempotency_keys (expires_at);

GRANT ALL ON public.api_idempotency_keys TO service_role;
ALTER TABLE public.api_idempotency_keys ENABLE ROW LEVEL SECURITY;
-- No policies: table is server-only; accessed exclusively via supabaseAdmin.

-- ---- Rate limits -------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.api_rate_limits (
  organization_id UUID NOT NULL,
  api_key_id UUID NOT NULL,
  bucket_kind TEXT NOT NULL,           -- 'read' | 'write' | 'ai'
  window_start TIMESTAMPTZ NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (api_key_id, bucket_kind, window_start),
  CONSTRAINT api_rate_limits_kind_ck CHECK (bucket_kind IN ('read','write','ai'))
);

CREATE INDEX IF NOT EXISTS api_rate_limits_org_idx
  ON public.api_rate_limits (organization_id, bucket_kind, window_start);
CREATE INDEX IF NOT EXISTS api_rate_limits_prune_idx
  ON public.api_rate_limits (window_start);

GRANT ALL ON public.api_rate_limits TO service_role;
ALTER TABLE public.api_rate_limits ENABLE ROW LEVEL SECURITY;

-- Atomic consume-and-count RPC. Returns the new count for this window so
-- callers can decide whether to reject.
CREATE OR REPLACE FUNCTION public.api_rate_limit_consume(
  _org UUID,
  _api_key UUID,
  _kind TEXT,
  _window_seconds INTEGER DEFAULT 60
) RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE _ws TIMESTAMPTZ; _new_count INT;
BEGIN
  IF _kind NOT IN ('read','write','ai') THEN
    RAISE EXCEPTION 'invalid bucket_kind';
  END IF;
  _ws := date_trunc('second', now() - (extract(epoch FROM now())::int % _window_seconds) * interval '1 second');
  INSERT INTO public.api_rate_limits (organization_id, api_key_id, bucket_kind, window_start, count)
  VALUES (_org, _api_key, _kind, _ws, 1)
  ON CONFLICT (api_key_id, bucket_kind, window_start)
  DO UPDATE SET count = public.api_rate_limits.count + 1
  RETURNING count INTO _new_count;
  RETURN _new_count;
END $$;

REVOKE EXECUTE ON FUNCTION public.api_rate_limit_consume(UUID,UUID,TEXT,INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_rate_limit_consume(UUID,UUID,TEXT,INTEGER) TO service_role;

CREATE OR REPLACE FUNCTION public.api_rate_limits_prune()
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public'
AS $$
  DELETE FROM public.api_rate_limits WHERE window_start < now() - interval '2 hours';
  DELETE FROM public.api_idempotency_keys WHERE expires_at < now();
$$;
REVOKE EXECUTE ON FUNCTION public.api_rate_limits_prune() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.api_rate_limits_prune() TO service_role;
