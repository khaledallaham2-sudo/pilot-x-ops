
-- ============================================================
-- OpsPilot AI Intelligence Layer
-- ============================================================

CREATE EXTENSION IF NOT EXISTS vector;

-- === Enums ===
DO $$ BEGIN
  CREATE TYPE public.conversation_mode AS ENUM ('human_only','copilot','ai_first','fully_automated');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TYPE public.ai_agent_status ADD VALUE IF NOT EXISTS 'testing';
EXCEPTION WHEN others THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.ai_interaction_kind AS ENUM (
    'copilot_reply','automatic_reply','summary','rewrite','translation','classification','playground','embedding'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.ai_feedback_outcome AS ENUM (
    'accepted','edited','discarded','human_takeover_after_response','escalated','resolved','reopened'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.escalation_reason AS ENUM (
    'human_requested','low_confidence','negative_sentiment','angry_sentiment',
    'billing_keyword','refund_keyword','legal_keyword','security_keyword',
    'vip_customer','max_messages','tag_match','high_priority','ai_failure','manual'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.quality_verdict AS ENUM (
    'good','needs_improvement','incorrect','missing_knowledge','correct_escalation','unnecessary_escalation'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.knowledge_gap_status AS ENUM ('open','planned','resolved','ignored');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- === Extend ai_agents ===
ALTER TABLE public.ai_agents
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS primary_language text DEFAULT 'en',
  ADD COLUMN IF NOT EXISTS supported_languages text[] DEFAULT ARRAY['en']::text[],
  ADD COLUMN IF NOT EXISTS custom_instructions text,
  ADD COLUMN IF NOT EXISTS conversation_mode public.conversation_mode DEFAULT 'copilot',
  ADD COLUMN IF NOT EXISTS confidence_threshold numeric(3,2) DEFAULT 0.70 CHECK (confidence_threshold BETWEEN 0 AND 1),
  ADD COLUMN IF NOT EXISTS auto_send_enabled boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS max_messages_before_escalation int DEFAULT 5,
  ADD COLUMN IF NOT EXISTS model text DEFAULT 'google/gemini-3.5-flash',
  ADD COLUMN IF NOT EXISTS activated_at timestamptz;

-- Migrate legacy 'language' into primary_language when set
UPDATE public.ai_agents SET primary_language = language WHERE language IS NOT NULL AND primary_language = 'en';
UPDATE public.ai_agents SET custom_instructions = instructions WHERE instructions IS NOT NULL AND custom_instructions IS NULL;

-- === Extend conversations for AI mode & handling ===
ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS ai_mode public.conversation_mode,
  ADD COLUMN IF NOT EXISTS ai_agent_id uuid REFERENCES public.ai_agents(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS ai_paused boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS ai_auto_message_count int DEFAULT 0,
  ADD COLUMN IF NOT EXISTS sentiment text,
  ADD COLUMN IF NOT EXISTS intent text,
  ADD COLUMN IF NOT EXISTS detected_language text;

-- === Extend organizations for AI defaults ===
ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS default_ai_mode public.conversation_mode DEFAULT 'copilot',
  ADD COLUMN IF NOT EXISTS default_ai_agent_id uuid REFERENCES public.ai_agents(id) ON DELETE SET NULL;

-- === Extend knowledge_articles for publishing lifecycle ===
ALTER TABLE public.knowledge_articles
  ADD COLUMN IF NOT EXISTS published_at timestamptz,
  ADD COLUMN IF NOT EXISTS embedding_generated_at timestamptz;

-- === ai_agent_escalation_rules ===
CREATE TABLE IF NOT EXISTS public.ai_agent_escalation_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  agent_id uuid NOT NULL REFERENCES public.ai_agents(id) ON DELETE CASCADE,
  reason public.escalation_reason NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (agent_id, reason)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_agent_escalation_rules TO authenticated;
GRANT ALL ON public.ai_agent_escalation_rules TO service_role;
ALTER TABLE public.ai_agent_escalation_rules ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org members manage escalation rules" ON public.ai_agent_escalation_rules
  FOR ALL TO authenticated USING (public.is_org_member(organization_id, auth.uid()))
  WITH CHECK (public.is_org_member(organization_id, auth.uid()));

-- === ai_agent_knowledge_sources (assign specific sources to agents) ===
CREATE TABLE IF NOT EXISTS public.ai_agent_knowledge_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  agent_id uuid NOT NULL REFERENCES public.ai_agents(id) ON DELETE CASCADE,
  knowledge_source_id uuid NOT NULL REFERENCES public.knowledge_sources(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (agent_id, knowledge_source_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_agent_knowledge_sources TO authenticated;
GRANT ALL ON public.ai_agent_knowledge_sources TO service_role;
ALTER TABLE public.ai_agent_knowledge_sources ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org members manage agent knowledge" ON public.ai_agent_knowledge_sources
  FOR ALL TO authenticated USING (public.is_org_member(organization_id, auth.uid()))
  WITH CHECK (public.is_org_member(organization_id, auth.uid()));

-- === knowledge_chunks (retrieval index) ===
CREATE TABLE IF NOT EXISTS public.knowledge_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  knowledge_source_id uuid REFERENCES public.knowledge_sources(id) ON DELETE CASCADE,
  knowledge_article_id uuid REFERENCES public.knowledge_articles(id) ON DELETE CASCADE,
  content text NOT NULL,
  embedding vector(768),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  token_estimate int,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.knowledge_chunks TO authenticated;
GRANT ALL ON public.knowledge_chunks TO service_role;
ALTER TABLE public.knowledge_chunks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org members read chunks" ON public.knowledge_chunks
  FOR SELECT TO authenticated USING (public.is_org_member(organization_id, auth.uid()));
CREATE POLICY "service_role writes chunks" ON public.knowledge_chunks
  FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE INDEX IF NOT EXISTS knowledge_chunks_org_idx ON public.knowledge_chunks(organization_id);
CREATE INDEX IF NOT EXISTS knowledge_chunks_embedding_idx ON public.knowledge_chunks USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);

-- Semantic search RPC (SECURITY DEFINER, org-scoped)
CREATE OR REPLACE FUNCTION public.match_knowledge_chunks(
  _org uuid,
  _agent uuid,
  _embedding vector(768),
  _limit int DEFAULT 5
) RETURNS TABLE (
  id uuid, content text, similarity float,
  knowledge_article_id uuid, knowledge_source_id uuid
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_org_member(_org, auth.uid()) AND auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Not authorized for organization';
  END IF;
  RETURN QUERY
  SELECT kc.id, kc.content, 1 - (kc.embedding <=> _embedding) AS similarity,
         kc.knowledge_article_id, kc.knowledge_source_id
  FROM public.knowledge_chunks kc
  WHERE kc.organization_id = _org
    AND kc.embedding IS NOT NULL
    AND (
      _agent IS NULL
      OR NOT EXISTS (SELECT 1 FROM public.ai_agent_knowledge_sources WHERE agent_id = _agent)
      OR kc.knowledge_source_id IN (
        SELECT knowledge_source_id FROM public.ai_agent_knowledge_sources WHERE agent_id = _agent
      )
    )
  ORDER BY kc.embedding <=> _embedding
  LIMIT _limit;
END; $$;

-- === ai_interactions (every AI call) ===
CREATE TABLE IF NOT EXISTS public.ai_interactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  agent_id uuid REFERENCES public.ai_agents(id) ON DELETE SET NULL,
  conversation_id uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
  message_id uuid REFERENCES public.messages(id) ON DELETE SET NULL,
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  kind public.ai_interaction_kind NOT NULL,
  model text,
  input_summary text,
  output text,
  confidence numeric(3,2),
  latency_ms int,
  input_tokens int,
  output_tokens int,
  estimated_cost numeric(10,6),
  knowledge_source_ids uuid[] DEFAULT '{}',
  knowledge_article_ids uuid[] DEFAULT '{}',
  escalation_triggered boolean DEFAULT false,
  escalation_reason public.escalation_reason,
  suggested_actions jsonb DEFAULT '[]'::jsonb,
  is_playground boolean DEFAULT false,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_interactions TO authenticated;
GRANT ALL ON public.ai_interactions TO service_role;
ALTER TABLE public.ai_interactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org members access ai_interactions" ON public.ai_interactions
  FOR ALL TO authenticated USING (public.is_org_member(organization_id, auth.uid()))
  WITH CHECK (public.is_org_member(organization_id, auth.uid()));
CREATE INDEX IF NOT EXISTS ai_interactions_org_created_idx ON public.ai_interactions(organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ai_interactions_conv_idx ON public.ai_interactions(conversation_id);

-- === ai_feedback ===
CREATE TABLE IF NOT EXISTS public.ai_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  interaction_id uuid REFERENCES public.ai_interactions(id) ON DELETE CASCADE,
  conversation_id uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  outcome public.ai_feedback_outcome NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_feedback TO authenticated;
GRANT ALL ON public.ai_feedback TO service_role;
ALTER TABLE public.ai_feedback ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org members access ai_feedback" ON public.ai_feedback
  FOR ALL TO authenticated USING (public.is_org_member(organization_id, auth.uid()))
  WITH CHECK (public.is_org_member(organization_id, auth.uid()));

-- === ai_usage_records (aggregatable) ===
CREATE TABLE IF NOT EXISTS public.ai_usage_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  agent_id uuid REFERENCES public.ai_agents(id) ON DELETE SET NULL,
  conversation_id uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
  interaction_id uuid REFERENCES public.ai_interactions(id) ON DELETE SET NULL,
  interaction_type public.ai_interaction_kind NOT NULL,
  model text,
  input_tokens int,
  output_tokens int,
  total_tokens int,
  estimated_cost numeric(10,6),
  latency_ms int,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.ai_usage_records TO authenticated;
GRANT ALL ON public.ai_usage_records TO service_role;
ALTER TABLE public.ai_usage_records ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org members read usage" ON public.ai_usage_records
  FOR SELECT TO authenticated USING (public.is_org_member(organization_id, auth.uid()));
CREATE POLICY "org members insert usage" ON public.ai_usage_records
  FOR INSERT TO authenticated WITH CHECK (public.is_org_member(organization_id, auth.uid()));
CREATE INDEX IF NOT EXISTS ai_usage_org_created_idx ON public.ai_usage_records(organization_id, created_at DESC);

-- === ai_escalations ===
CREATE TABLE IF NOT EXISTS public.ai_escalations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  agent_id uuid REFERENCES public.ai_agents(id) ON DELETE SET NULL,
  reason public.escalation_reason NOT NULL,
  detail text,
  resolved_at timestamptz,
  resolved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_escalations TO authenticated;
GRANT ALL ON public.ai_escalations TO service_role;
ALTER TABLE public.ai_escalations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org members access escalations" ON public.ai_escalations
  FOR ALL TO authenticated USING (public.is_org_member(organization_id, auth.uid()))
  WITH CHECK (public.is_org_member(organization_id, auth.uid()));

-- === ai_quality_reviews ===
CREATE TABLE IF NOT EXISTS public.ai_quality_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  interaction_id uuid REFERENCES public.ai_interactions(id) ON DELETE SET NULL,
  agent_id uuid REFERENCES public.ai_agents(id) ON DELETE SET NULL,
  trigger text NOT NULL,
  verdict public.quality_verdict,
  reviewer_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewer_notes text,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_quality_reviews TO authenticated;
GRANT ALL ON public.ai_quality_reviews TO service_role;
ALTER TABLE public.ai_quality_reviews ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org members access quality reviews" ON public.ai_quality_reviews
  FOR ALL TO authenticated USING (public.is_org_member(organization_id, auth.uid()))
  WITH CHECK (public.is_org_member(organization_id, auth.uid()));

-- === knowledge_gaps ===
CREATE TABLE IF NOT EXISTS public.knowledge_gaps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  normalized_question text NOT NULL,
  example_customer_message text,
  suggested_title text,
  frequency int NOT NULL DEFAULT 1,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  related_conversation_id uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
  status public.knowledge_gap_status NOT NULL DEFAULT 'open',
  resolved_article_id uuid REFERENCES public.knowledge_articles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, normalized_question)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.knowledge_gaps TO authenticated;
GRANT ALL ON public.knowledge_gaps TO service_role;
ALTER TABLE public.knowledge_gaps ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org members manage knowledge gaps" ON public.knowledge_gaps
  FOR ALL TO authenticated USING (public.is_org_member(organization_id, auth.uid()))
  WITH CHECK (public.is_org_member(organization_id, auth.uid()));

-- === updated_at triggers ===
DO $$ BEGIN
  CREATE TRIGGER trg_ai_escalation_rules_updated BEFORE UPDATE ON public.ai_agent_escalation_rules
    FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TRIGGER trg_knowledge_chunks_updated BEFORE UPDATE ON public.knowledge_chunks
    FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TRIGGER trg_knowledge_gaps_updated BEFORE UPDATE ON public.knowledge_gaps
    FOR EACH ROW EXECUTE FUNCTION public.tg_set_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- === Helper: role check ===
CREATE OR REPLACE FUNCTION public.can_manage_ai(_org uuid, _user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_org_role(_org, _user, ARRAY['owner','admin','manager']::member_role[]);
$$;
