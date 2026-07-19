DO $$
DECLARE fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'tg_emit_customer_events','tg_emit_company_events','tg_emit_conversation_events',
    'tg_emit_message_events','tg_emit_ticket_events','tg_emit_task_events',
    'tg_emit_ai_escalation_events','tg_emit_knowledge_gap_events','tg_emit_ai_agent_events',
    'tg_emit_organization_events','tg_emit_portal_message_alias','tg_emit_portal_support_request_alias'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%I() FROM PUBLIC, anon, authenticated', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I() TO service_role', fn);
  END LOOP;
END $$;