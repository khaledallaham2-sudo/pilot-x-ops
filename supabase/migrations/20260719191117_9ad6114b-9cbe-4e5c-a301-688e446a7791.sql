CREATE OR REPLACE FUNCTION public.tg_emit_customer_events()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.emit_event(NEW.organization_id, 'customer.created', 'customer', NEW.id,
      jsonb_build_object('email', NEW.email, 'full_name', NEW.full_name));
  ELSIF TG_OP = 'UPDATE' THEN
    PERFORM public.emit_event(NEW.organization_id, 'customer.updated', 'customer', NEW.id,
      jsonb_build_object('email', NEW.email, 'full_name', NEW.full_name));
  END IF;
  RETURN NEW;
END
$function$;