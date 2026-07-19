-- Restore EXECUTE on can_manage_ai for authenticated so RLS policies that
-- reference it (e.g. automations "managers manage") don't 403.
-- Function is STABLE SECURITY DEFINER and returns only a boolean.
GRANT EXECUTE ON FUNCTION public.can_manage_ai(uuid, uuid) TO authenticated;