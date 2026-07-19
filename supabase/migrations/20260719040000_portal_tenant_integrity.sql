-- =====================================================================
-- OpsPilot Phase 4 Customer Portal — tenant-integrity triggers.
--
-- Ensures portal_sessions.customer_id and portal_events.customer_id always
-- belong to the same organization as the row's organization_id. The app
-- layer always derives both from the resolved portal/customer lookup, but
-- these triggers are defense-in-depth against service-role bugs that could
-- accidentally cross tenant boundaries.
--
-- Additive, idempotent. Applied on top of all existing migrations.
-- =====================================================================

-- 1. portal_sessions: customer must belong to the session's organization.
CREATE OR REPLACE FUNCTION public.tg_portal_sessions_customer_same_org()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _c UUID;
BEGIN
  IF NEW.customer_id IS NOT NULL THEN
    SELECT organization_id INTO _c FROM public.customers WHERE id = NEW.customer_id;
    IF _c IS NULL THEN
      RAISE EXCEPTION 'portal_sessions_same_org: customer % not found', NEW.customer_id;
    END IF;
    IF _c <> NEW.organization_id THEN
      RAISE EXCEPTION 'portal_sessions_same_org: customer.org % <> session.org %',
        _c, NEW.organization_id;
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.tg_portal_sessions_customer_same_org() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS portal_sessions_customer_same_org ON public.portal_sessions;
CREATE TRIGGER portal_sessions_customer_same_org
  BEFORE INSERT OR UPDATE OF customer_id, organization_id ON public.portal_sessions
  FOR EACH ROW EXECUTE FUNCTION public.tg_portal_sessions_customer_same_org();

-- 2. portal_events: customer (when set) must belong to the event's organization.
CREATE OR REPLACE FUNCTION public.tg_portal_events_customer_same_org()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _c UUID;
BEGIN
  IF NEW.customer_id IS NOT NULL THEN
    SELECT organization_id INTO _c FROM public.customers WHERE id = NEW.customer_id;
    IF _c IS NULL THEN
      RAISE EXCEPTION 'portal_events_same_org: customer % not found', NEW.customer_id;
    END IF;
    IF _c <> NEW.organization_id THEN
      RAISE EXCEPTION 'portal_events_same_org: customer.org % <> event.org %',
        _c, NEW.organization_id;
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.tg_portal_events_customer_same_org() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS portal_events_customer_same_org ON public.portal_events;
CREATE TRIGGER portal_events_customer_same_org
  BEFORE INSERT OR UPDATE OF customer_id, organization_id ON public.portal_events
  FOR EACH ROW EXECUTE FUNCTION public.tg_portal_events_customer_same_org();

-- 3. portal_rate_limits: organization (when set) must be valid (FK already
--    guarantees this; no cross-table check needed — bucket_key is opaque).
--    No trigger needed here.

-- 4. ticket_comments.visibility already has a CHECK constraint from Stage A.
--    Add a trigger to ensure the ticket belongs to the same org as the comment.
CREATE OR REPLACE FUNCTION public.tg_ticket_comments_same_org()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _t UUID;
BEGIN
  SELECT organization_id INTO _t FROM public.tickets WHERE id = NEW.ticket_id;
  IF _t IS NULL THEN
    RAISE EXCEPTION 'ticket_comments_same_org: ticket % not found', NEW.ticket_id;
  END IF;
  IF _t <> NEW.organization_id THEN
    RAISE EXCEPTION 'ticket_comments_same_org: ticket.org % <> comment.org %',
      _t, NEW.organization_id;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.tg_ticket_comments_same_org() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS ticket_comments_same_org ON public.ticket_comments;
CREATE TRIGGER ticket_comments_same_org
  BEFORE INSERT OR UPDATE OF ticket_id, organization_id ON public.ticket_comments
  FOR EACH ROW EXECUTE FUNCTION public.tg_ticket_comments_same_org();
