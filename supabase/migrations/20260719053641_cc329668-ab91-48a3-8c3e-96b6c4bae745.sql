
-- =========================================================================
-- Phase 6 · Stages A–D: Billing foundation
-- =========================================================================

-- ---------- 1. billing_plans ---------------------------------------------
CREATE TABLE public.billing_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,                     -- 'starter' | 'professional' | 'business' | 'enterprise' | 'internal'
  name TEXT NOT NULL,
  description TEXT,
  tier INT NOT NULL DEFAULT 0,                   -- ordering, higher = more premium
  is_public BOOLEAN NOT NULL DEFAULT true,       -- shown on public pricing
  is_internal BOOLEAN NOT NULL DEFAULT false,    -- assignable only via server admin path
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT ON public.billing_plans TO authenticated;
GRANT ALL ON public.billing_plans TO service_role;
ALTER TABLE public.billing_plans ENABLE ROW LEVEL SECURITY;
CREATE POLICY "plans_read_authenticated" ON public.billing_plans
  FOR SELECT TO authenticated USING (status = 'active');
CREATE TRIGGER billing_plans_set_updated_at BEFORE UPDATE ON public.billing_plans
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- ---------- 2. billing_plan_prices ---------------------------------------
CREATE TABLE public.billing_plan_prices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id UUID NOT NULL REFERENCES public.billing_plans(id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'paddle' CHECK (provider IN ('paddle','stripe','manual')),
  provider_price_id TEXT,                         -- Paddle price id; nullable for enterprise/manual
  currency TEXT NOT NULL DEFAULT 'usd',
  interval TEXT NOT NULL CHECK (interval IN ('month','year','one_time')),
  unit_amount INT,                                -- in minor units (cents); null for custom
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_price_id)
);
GRANT SELECT ON public.billing_plan_prices TO authenticated;
GRANT ALL ON public.billing_plan_prices TO service_role;
ALTER TABLE public.billing_plan_prices ENABLE ROW LEVEL SECURITY;
CREATE POLICY "plan_prices_read_authenticated" ON public.billing_plan_prices
  FOR SELECT TO authenticated USING (status = 'active');
CREATE TRIGGER billing_plan_prices_set_updated_at BEFORE UPDATE ON public.billing_plan_prices
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- ---------- 3. billing_entitlements --------------------------------------
-- Feature keys are namespaced strings. value_type controls which value col to read.
CREATE TABLE public.billing_entitlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id UUID NOT NULL REFERENCES public.billing_plans(id) ON DELETE CASCADE,
  feature_key TEXT NOT NULL,
  value_type TEXT NOT NULL CHECK (value_type IN ('boolean','number','unlimited')),
  bool_value BOOLEAN,
  num_value BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (plan_id, feature_key)
);
GRANT SELECT ON public.billing_entitlements TO authenticated;
GRANT ALL ON public.billing_entitlements TO service_role;
ALTER TABLE public.billing_entitlements ENABLE ROW LEVEL SECURITY;
CREATE POLICY "entitlements_read_authenticated" ON public.billing_entitlements
  FOR SELECT TO authenticated USING (true);
CREATE TRIGGER billing_entitlements_set_updated_at BEFORE UPDATE ON public.billing_entitlements
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- ---------- 4. organization_subscriptions --------------------------------
CREATE TABLE public.organization_subscriptions (
  organization_id UUID PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  plan_id UUID NOT NULL REFERENCES public.billing_plans(id),
  provider TEXT NOT NULL DEFAULT 'paddle' CHECK (provider IN ('paddle','stripe','manual','internal')),
  provider_customer_id TEXT,
  provider_subscription_id TEXT,
  provider_price_id TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN (
    'trialing','active','past_due','unpaid','canceled','incomplete','incomplete_expired','paused','internal'
  )),
  current_period_start TIMESTAMPTZ,
  current_period_end TIMESTAMPTZ,
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT false,
  canceled_at TIMESTAMPTZ,
  trial_start TIMESTAMPTZ,
  trial_end TIMESTAMPTZ,
  last_event_at TIMESTAMPTZ,        -- Stripe/Paddle event created_at, used for ordering (Stage K)
  last_event_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_subscription_id)
);
GRANT SELECT ON public.organization_subscriptions TO authenticated;
GRANT ALL ON public.organization_subscriptions TO service_role;
ALTER TABLE public.organization_subscriptions ENABLE ROW LEVEL SECURITY;
-- Any active member of the org may read their org's subscription state.
CREATE POLICY "org_subs_read_members" ON public.organization_subscriptions
  FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id, auth.uid()));
-- Writes are service_role only (Paddle webhook + admin flows).
CREATE TRIGGER organization_subscriptions_set_updated_at BEFORE UPDATE ON public.organization_subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();
CREATE INDEX organization_subscriptions_customer_idx
  ON public.organization_subscriptions (provider, provider_customer_id);

-- ---------- 5. organization_entitlement_overrides ------------------------
CREATE TABLE public.organization_entitlement_overrides (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  feature_key TEXT NOT NULL,
  value_type TEXT NOT NULL CHECK (value_type IN ('boolean','number','unlimited')),
  bool_value BOOLEAN,
  num_value BIGINT,
  reason TEXT,
  created_by UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, feature_key)
);
GRANT SELECT ON public.organization_entitlement_overrides TO authenticated;
GRANT ALL ON public.organization_entitlement_overrides TO service_role;
ALTER TABLE public.organization_entitlement_overrides ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_overrides_read_members" ON public.organization_entitlement_overrides
  FOR SELECT TO authenticated
  USING (public.is_org_member(organization_id, auth.uid()));
-- Writes are service_role only (platform-admin path).
CREATE TRIGGER org_entitlement_overrides_set_updated_at BEFORE UPDATE ON public.organization_entitlement_overrides
  FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();

-- ---------- 6. billing_provider_events (idempotency log) -----------------
CREATE TABLE public.billing_provider_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider TEXT NOT NULL CHECK (provider IN ('paddle','stripe')),
  provider_event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  event_created_at TIMESTAMPTZ,
  organization_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received','processed','failed','ignored')),
  error TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ,
  UNIQUE (provider, provider_event_id)
);
GRANT ALL ON public.billing_provider_events TO service_role;
ALTER TABLE public.billing_provider_events ENABLE ROW LEVEL SECURITY;
-- No authenticated policy — service role only.

-- =========================================================================
-- Seed default plans + entitlements
-- =========================================================================

INSERT INTO public.billing_plans (code, name, description, tier, is_public, is_internal) VALUES
  ('starter',      'Starter',      'Get started with essential support tooling.',     10, true,  false),
  ('professional', 'Professional', 'AI agents, knowledge base, automations, API.',    20, true,  false),
  ('business',     'Business',     'Higher limits, advanced analytics, priority.',    30, true,  false),
  ('enterprise',   'Enterprise',   'Custom limits, contractual support, SSO.',        40, true,  false),
  ('internal',     'Internal',     'OpsPilot internal / development workspaces.',    100, false, true);

-- Helper: quick entitlement inserter
DO $$
DECLARE
  starter UUID; pro UUID; biz UUID; ent UUID; internal UUID;
BEGIN
  SELECT id INTO starter  FROM public.billing_plans WHERE code = 'starter';
  SELECT id INTO pro      FROM public.billing_plans WHERE code = 'professional';
  SELECT id INTO biz      FROM public.billing_plans WHERE code = 'business';
  SELECT id INTO ent      FROM public.billing_plans WHERE code = 'enterprise';
  SELECT id INTO internal FROM public.billing_plans WHERE code = 'internal';

  -- (plan, feature, type, bool, num)
  INSERT INTO public.billing_entitlements (plan_id, feature_key, value_type, bool_value, num_value) VALUES
    -- ---- Starter
    (starter, 'email_channel',        'boolean', true,  NULL),
    (starter, 'live_chat',            'boolean', true,  NULL),
    (starter, 'customer_portal',      'boolean', true,  NULL),
    (starter, 'knowledge_base',       'boolean', true,  NULL),
    (starter, 'ai_copilot',           'boolean', false, NULL),
    (starter, 'ai_agents',            'boolean', false, NULL),
    (starter, 'ai_first',             'boolean', false, NULL),
    (starter, 'fully_automated_ai',   'boolean', false, NULL),
    (starter, 'automations',          'boolean', true,  NULL),
    (starter, 'api_access',           'boolean', false, NULL),
    (starter, 'webhooks',             'boolean', false, NULL),
    (starter, 'n8n',                  'boolean', false, NULL),
    (starter, 'analytics',            'boolean', true,  NULL),
    (starter, 'advanced_analytics',   'boolean', false, NULL),
    (starter, 'custom_domains',       'boolean', false, NULL),
    (starter, 'team_seats',           'number',  NULL,  3),
    (starter, 'active_ai_agents',     'number',  NULL,  0),
    (starter, 'ai_interactions',      'number',  NULL,  100),
    (starter, 'automation_runs',      'number',  NULL,  500),
    (starter, 'api_requests',         'number',  NULL,  0),
    (starter, 'webhook_deliveries',   'number',  NULL,  0),
    (starter, 'monthly_conversations','number',  NULL,  500),

    -- ---- Professional
    (pro, 'email_channel',        'boolean', true,  NULL),
    (pro, 'live_chat',            'boolean', true,  NULL),
    (pro, 'customer_portal',      'boolean', true,  NULL),
    (pro, 'knowledge_base',       'boolean', true,  NULL),
    (pro, 'ai_copilot',           'boolean', true,  NULL),
    (pro, 'ai_agents',            'boolean', true,  NULL),
    (pro, 'ai_first',             'boolean', true,  NULL),
    (pro, 'fully_automated_ai',   'boolean', false, NULL),
    (pro, 'automations',          'boolean', true,  NULL),
    (pro, 'api_access',           'boolean', true,  NULL),
    (pro, 'webhooks',             'boolean', true,  NULL),
    (pro, 'n8n',                  'boolean', true,  NULL),
    (pro, 'analytics',            'boolean', true,  NULL),
    (pro, 'advanced_analytics',   'boolean', false, NULL),
    (pro, 'custom_domains',       'boolean', false, NULL),
    (pro, 'team_seats',           'number',  NULL,  10),
    (pro, 'active_ai_agents',     'number',  NULL,  3),
    (pro, 'ai_interactions',      'number',  NULL,  5000),
    (pro, 'automation_runs',      'number',  NULL,  10000),
    (pro, 'api_requests',         'number',  NULL,  100000),
    (pro, 'webhook_deliveries',   'number',  NULL,  50000),
    (pro, 'monthly_conversations','number',  NULL,  5000),

    -- ---- Business
    (biz, 'email_channel',        'boolean', true,  NULL),
    (biz, 'live_chat',            'boolean', true,  NULL),
    (biz, 'customer_portal',      'boolean', true,  NULL),
    (biz, 'knowledge_base',       'boolean', true,  NULL),
    (biz, 'ai_copilot',           'boolean', true,  NULL),
    (biz, 'ai_agents',            'boolean', true,  NULL),
    (biz, 'ai_first',             'boolean', true,  NULL),
    (biz, 'fully_automated_ai',   'boolean', true,  NULL),
    (biz, 'automations',          'boolean', true,  NULL),
    (biz, 'api_access',           'boolean', true,  NULL),
    (biz, 'webhooks',             'boolean', true,  NULL),
    (biz, 'n8n',                  'boolean', true,  NULL),
    (biz, 'analytics',            'boolean', true,  NULL),
    (biz, 'advanced_analytics',   'boolean', true,  NULL),
    (biz, 'custom_domains',       'boolean', true,  NULL),
    (biz, 'team_seats',           'number',  NULL,  25),
    (biz, 'active_ai_agents',     'number',  NULL,  10),
    (biz, 'ai_interactions',      'number',  NULL,  25000),
    (biz, 'automation_runs',      'number',  NULL,  100000),
    (biz, 'api_requests',         'number',  NULL,  500000),
    (biz, 'webhook_deliveries',   'number',  NULL,  250000),
    (biz, 'monthly_conversations','number',  NULL,  25000),

    -- ---- Enterprise (mostly unlimited flags; concrete caps via overrides)
    (ent, 'email_channel',        'boolean',   true,  NULL),
    (ent, 'live_chat',            'boolean',   true,  NULL),
    (ent, 'customer_portal',      'boolean',   true,  NULL),
    (ent, 'knowledge_base',       'boolean',   true,  NULL),
    (ent, 'ai_copilot',           'boolean',   true,  NULL),
    (ent, 'ai_agents',            'boolean',   true,  NULL),
    (ent, 'ai_first',             'boolean',   true,  NULL),
    (ent, 'fully_automated_ai',   'boolean',   true,  NULL),
    (ent, 'automations',          'boolean',   true,  NULL),
    (ent, 'api_access',           'boolean',   true,  NULL),
    (ent, 'webhooks',             'boolean',   true,  NULL),
    (ent, 'n8n',                  'boolean',   true,  NULL),
    (ent, 'analytics',            'boolean',   true,  NULL),
    (ent, 'advanced_analytics',   'boolean',   true,  NULL),
    (ent, 'custom_domains',       'boolean',   true,  NULL),
    (ent, 'team_seats',           'unlimited', NULL, NULL),
    (ent, 'active_ai_agents',     'unlimited', NULL, NULL),
    (ent, 'ai_interactions',      'unlimited', NULL, NULL),
    (ent, 'automation_runs',      'unlimited', NULL, NULL),
    (ent, 'api_requests',         'unlimited', NULL, NULL),
    (ent, 'webhook_deliveries',   'unlimited', NULL, NULL),
    (ent, 'monthly_conversations','unlimited', NULL, NULL),

    -- ---- Internal (dev workspace — everything unlimited)
    (internal, 'email_channel',        'boolean',   true,  NULL),
    (internal, 'live_chat',            'boolean',   true,  NULL),
    (internal, 'customer_portal',      'boolean',   true,  NULL),
    (internal, 'knowledge_base',       'boolean',   true,  NULL),
    (internal, 'ai_copilot',           'boolean',   true,  NULL),
    (internal, 'ai_agents',            'boolean',   true,  NULL),
    (internal, 'ai_first',             'boolean',   true,  NULL),
    (internal, 'fully_automated_ai',   'boolean',   true,  NULL),
    (internal, 'automations',          'boolean',   true,  NULL),
    (internal, 'api_access',           'boolean',   true,  NULL),
    (internal, 'webhooks',             'boolean',   true,  NULL),
    (internal, 'n8n',                  'boolean',   true,  NULL),
    (internal, 'analytics',            'boolean',   true,  NULL),
    (internal, 'advanced_analytics',   'boolean',   true,  NULL),
    (internal, 'custom_domains',       'boolean',   true,  NULL),
    (internal, 'team_seats',           'unlimited', NULL, NULL),
    (internal, 'active_ai_agents',     'unlimited', NULL, NULL),
    (internal, 'ai_interactions',      'unlimited', NULL, NULL),
    (internal, 'automation_runs',      'unlimited', NULL, NULL),
    (internal, 'api_requests',         'unlimited', NULL, NULL),
    (internal, 'webhook_deliveries',   'unlimited', NULL, NULL),
    (internal, 'monthly_conversations','unlimited', NULL, NULL);
END $$;

-- =========================================================================
-- Stage Q: Grandfather every existing organization onto the internal plan
-- so no current workspace is locked out when entitlement checks turn on.
-- =========================================================================
INSERT INTO public.organization_subscriptions
  (organization_id, plan_id, provider, status)
SELECT o.id,
       (SELECT id FROM public.billing_plans WHERE code = 'internal'),
       'internal',
       'internal'
FROM public.organizations o
ON CONFLICT (organization_id) DO NOTHING;

-- Auto-attach new organizations to the internal plan for now.
-- Stage H will replace this default with a Paddle-driven flow (trial or
-- explicit plan selection at signup / after checkout).
CREATE OR REPLACE FUNCTION public.tg_organizations_default_subscription()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE _plan UUID;
BEGIN
  SELECT id INTO _plan FROM public.billing_plans WHERE code = 'internal';
  INSERT INTO public.organization_subscriptions
    (organization_id, plan_id, provider, status)
  VALUES (NEW.id, _plan, 'internal', 'internal')
  ON CONFLICT (organization_id) DO NOTHING;
  RETURN NEW;
END $$;

CREATE TRIGGER organizations_default_subscription
  AFTER INSERT ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.tg_organizations_default_subscription();

-- =========================================================================
-- Effective-entitlement resolver (SECURITY DEFINER).
-- Members of the org may call it; anyone else is rejected. Returns the
-- resolved entitlement for (org, feature_key), applying override precedence
-- over the plan default. Subscription-status gating is applied in the
-- application layer (see src/lib/billing/entitlements.server.ts) so we do
-- not need to hard-code state policy in SQL.
-- =========================================================================
CREATE OR REPLACE FUNCTION public.billing_effective_entitlement(_org UUID, _feature TEXT)
RETURNS TABLE (
  value_type TEXT,
  bool_value BOOLEAN,
  num_value BIGINT,
  source TEXT,
  plan_code TEXT,
  subscription_status TEXT
)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE _plan UUID; _plan_code TEXT; _status TEXT;
BEGIN
  IF NOT public.is_org_member(_org, auth.uid()) AND auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Not authorized for organization';
  END IF;

  SELECT s.plan_id, s.status, p.code
    INTO _plan, _status, _plan_code
    FROM public.organization_subscriptions s
    JOIN public.billing_plans p ON p.id = s.plan_id
   WHERE s.organization_id = _org;

  IF _plan IS NULL THEN
    -- No subscription row → treat as no access. Application layer decides
    -- whether to surface subscription_required.
    RETURN QUERY SELECT NULL::text, NULL::boolean, NULL::bigint, 'none'::text, NULL::text, NULL::text;
    RETURN;
  END IF;

  -- Override wins if present.
  RETURN QUERY
  SELECT o.value_type, o.bool_value, o.num_value, 'override'::text, _plan_code, _status
    FROM public.organization_entitlement_overrides o
   WHERE o.organization_id = _org AND o.feature_key = _feature;
  IF FOUND THEN RETURN; END IF;

  RETURN QUERY
  SELECT e.value_type, e.bool_value, e.num_value, 'plan'::text, _plan_code, _status
    FROM public.billing_entitlements e
   WHERE e.plan_id = _plan AND e.feature_key = _feature;
END $$;

REVOKE ALL ON FUNCTION public.billing_effective_entitlement(UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.billing_effective_entitlement(UUID, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.billing_effective_entitlement(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.billing_effective_entitlement(UUID, TEXT) TO service_role;
