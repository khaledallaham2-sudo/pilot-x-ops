
DO $$
DECLARE
  _org_id UUID := '00000000-0000-0000-0000-0000000705d1';
  _channel_id UUID := '00000000-0000-0000-0000-0000000705d2';
  _agent_id UUID := '00000000-0000-0000-0000-0000000705d3';
  _kb_source_id UUID := '00000000-0000-0000-0000-0000000705d4';
  _kb_article_id UUID := '00000000-0000-0000-0000-0000000705d5';
BEGIN
  INSERT INTO public.organizations (id, name, slug, industry, timezone, brand_color, plan)
  VALUES (_org_id, 'OpsPilot HQ', 'opspilot-hq', 'SaaS', 'UTC', '#6366F1', 'internal')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.channel_accounts (id, organization_id, channel, name, status, default_ai_mode)
  VALUES (_channel_id, _org_id, 'live_chat', 'OpsPilot Website Chat', 'active', 'ai_first')
  ON CONFLICT (id) DO UPDATE
    SET status = 'active', default_ai_mode = 'ai_first';

  INSERT INTO public.chat_widget_settings (
    channel_account_id, organization_id, public_key, enabled,
    brand_color, launcher_position, welcome_title, welcome_message,
    offline_message, require_email, require_name, allowed_domains, csat_enabled
  )
  VALUES (
    _channel_id, _org_id, 'opspilot_hq_public', true,
    '#6366F1', 'bottom-right', 'Chat with OpsPilot',
    'Ask us anything about pricing, features, or getting started.',
    'We''re briefly away — leave a message and we''ll reply by email.',
    true, true,
    ARRAY['lovable.app','opspilot.com','opspilot.ai'],
    false
  )
  ON CONFLICT (channel_account_id) DO UPDATE
    SET enabled = true,
        allowed_domains = EXCLUDED.allowed_domains,
        welcome_title = EXCLUDED.welcome_title,
        welcome_message = EXCLUDED.welcome_message,
        brand_color = EXCLUDED.brand_color;

  INSERT INTO public.ai_agents (
    id, organization_id, name, role, tone, status,
    model, auto_send_enabled, confidence_threshold, max_messages_before_escalation,
    custom_instructions
  )
  VALUES (
    _agent_id, _org_id, 'Ops', 'OpsPilot sales & support', 'friendly, concise, product-savvy', 'active',
    'google/gemini-2.5-flash', true, 0.65, 6,
    'You represent OpsPilot, an AI operating system for customer operations. '
    || 'OpsPilot unifies a unified inbox, AI agents, knowledge base, automations, CRM, ticketing, '
    || 'a customer portal, and a public API. Plans: Starter $99/mo (3 seats, 1 agent, 1k AI convos), '
    || 'Professional $299/mo (10 seats, 5 agents, 10k AI convos), Business $799/mo (25 seats, unlimited agents, 50k AI convos), '
    || 'Enterprise custom. All plans include a 14-day free trial with no credit card. '
    || 'Answer questions about pricing, features, integrations, security (RLS, audit logs, GDPR), and getting started. '
    || 'If the visitor asks for a human, wants a demo call, mentions billing disputes, legal, or security incidents — escalate. '
    || 'Never invent policies, prices, or SLAs beyond what you know.'
  )
  ON CONFLICT (id) DO UPDATE
    SET status = 'active', auto_send_enabled = true;

  UPDATE public.channel_accounts SET default_agent_id = _agent_id WHERE id = _channel_id;

  INSERT INTO public.knowledge_sources (id, organization_id, kind, name, status)
  VALUES (_kb_source_id, _org_id, 'manual', 'OpsPilot product facts', 'ready')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.knowledge_articles (
    id, organization_id, source_id, title, slug, status, visibility, body, excerpt, published_at
  )
  VALUES (
    _kb_article_id, _org_id, _kb_source_id,
    'OpsPilot at a glance',
    'opspilot-at-a-glance',
    'published', 'internal',
    E'# What OpsPilot is\nOpsPilot is an AI operating system for customer operations. It unifies:\n- Unified inbox (email, live chat, customer portal)\n- AI agents with knowledge, tools, and escalation rules\n- Knowledge base with RAG-powered answers\n- Automation builder (WHEN / IF / THEN)\n- CRM (customers + companies)\n- Ticketing\n- Branded customer portal with public knowledge\n- Versioned public API (/api/v1) and outgoing webhooks\n\n# Plans\n- Starter — $99/mo. 3 seats, 1 AI agent, 1,000 AI conversations, email + chat.\n- Professional — $299/mo. 10 seats, 5 AI agents, 10,000 AI conversations, automations, all channels.\n- Business — $799/mo. 25 seats, unlimited AI agents, 50,000 AI conversations, SLA policies, API + webhooks.\n- Enterprise — custom. Unlimited seats, SSO/SAML, dedicated support, SOC2 assistance, custom SLA.\nAll plans include a 14-day free trial, no credit card required. Annual billing is available at ~20% discount.\n\n# Security\nRow-level tenant isolation on every table, audit logs, GDPR-conscious architecture, SSO-ready. Data is encrypted in transit and at rest.\n\n# Getting started\n1. Sign up at the marketing site.\n2. Complete the 3-minute onboarding.\n3. Connect a channel (email, chat widget, or the portal).\n4. Create your first AI agent, feed it your knowledge base, and set escalation rules.\n\n# Human handoff\nIf a visitor asks for a person, mentions a billing dispute, legal matter, or security incident, escalate immediately to the sales/support team.',
    'What OpsPilot is, pricing, security posture, and how to get started.',
    now()
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.ai_agent_knowledge_sources (agent_id, knowledge_source_id, organization_id)
  VALUES (_agent_id, _kb_source_id, _org_id)
  ON CONFLICT DO NOTHING;
END $$;
