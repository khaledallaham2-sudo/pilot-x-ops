
-- Grants for the chat widget stack. RLS policies already scope access; this
-- just gives the Data API roles permission to see the rows.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.chat_widget_settings TO authenticated;
GRANT ALL ON public.chat_widget_settings TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.channel_accounts TO authenticated;
GRANT ALL ON public.channel_accounts TO service_role;

GRANT ALL ON public.chat_visitors TO service_role;
GRANT ALL ON public.visitor_sessions TO service_role;
GRANT ALL ON public.widget_signing_secrets TO service_role;
GRANT ALL ON public.visitor_message_rate_limits TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.conversations TO authenticated;
GRANT ALL ON public.conversations TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.messages TO authenticated;
GRANT ALL ON public.messages TO service_role;

GRANT ALL ON public.ai_response_locks TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_agents TO authenticated;
GRANT ALL ON public.ai_agents TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_interactions TO authenticated;
GRANT ALL ON public.ai_interactions TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_usage_records TO authenticated;
GRANT ALL ON public.ai_usage_records TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_escalations TO authenticated;
GRANT ALL ON public.ai_escalations TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.conversation_events TO authenticated;
GRANT ALL ON public.conversation_events TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.knowledge_articles TO authenticated;
GRANT ALL ON public.knowledge_articles TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.knowledge_sources TO authenticated;
GRANT ALL ON public.knowledge_sources TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.knowledge_chunks TO authenticated;
GRANT ALL ON public.knowledge_chunks TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_agent_knowledge_sources TO authenticated;
GRANT ALL ON public.ai_agent_knowledge_sources TO service_role;
