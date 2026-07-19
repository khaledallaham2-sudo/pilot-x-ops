
CREATE OR REPLACE FUNCTION public.tg_meter_conversation_usage()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.billing_usage_ledger
    (organization_id, metric, quantity, source_type, source_id, idempotency_key, occurred_at, metadata)
  VALUES
    (NEW.organization_id, 'monthly_conversations', 1, 'conversation', NEW.id::text,
     'conv:' || NEW.id::text, COALESCE(NEW.created_at, now()),
     jsonb_build_object('channel', NEW.channel))
  ON CONFLICT (organization_id, metric, idempotency_key) DO NOTHING;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS tg_conversations_meter_usage ON public.conversations;
CREATE TRIGGER tg_conversations_meter_usage
  AFTER INSERT ON public.conversations
  FOR EACH ROW EXECUTE FUNCTION public.tg_meter_conversation_usage();
