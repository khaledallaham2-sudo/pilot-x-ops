
ALTER TABLE public.webhook_endpoint_secrets
  ADD COLUMN IF NOT EXISTS wrapped_secret TEXT;

-- Prevent authenticated clients from reading the wrapped secret via
-- PostgREST by revoking column-level SELECT to non-service roles.
REVOKE SELECT (wrapped_secret) ON public.webhook_endpoint_secrets FROM authenticated;
REVOKE SELECT (wrapped_secret) ON public.webhook_endpoint_secrets FROM anon;
