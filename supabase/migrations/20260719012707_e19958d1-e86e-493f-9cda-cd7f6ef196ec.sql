
-- 1. Lock down SECURITY DEFINER helpers to service_role
REVOKE EXECUTE ON FUNCTION public.match_knowledge_chunks(uuid, uuid, vector, integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.can_manage_ai(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.match_knowledge_chunks(uuid, uuid, vector, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.can_manage_ai(uuid, uuid) TO service_role;

-- 2. Cross-tenant validation for ai_agent_knowledge_sources
DROP POLICY IF EXISTS "org members manage agent knowledge" ON public.ai_agent_knowledge_sources;
CREATE POLICY "org members manage agent knowledge"
ON public.ai_agent_knowledge_sources
FOR ALL
TO authenticated
USING (
  public.is_org_member(organization_id, auth.uid())
  AND EXISTS (SELECT 1 FROM public.ai_agents a WHERE a.id = ai_agent_knowledge_sources.agent_id AND a.organization_id = ai_agent_knowledge_sources.organization_id)
  AND EXISTS (SELECT 1 FROM public.knowledge_sources ks WHERE ks.id = ai_agent_knowledge_sources.knowledge_source_id AND ks.organization_id = ai_agent_knowledge_sources.organization_id)
)
WITH CHECK (
  public.is_org_member(organization_id, auth.uid())
  AND EXISTS (SELECT 1 FROM public.ai_agents a WHERE a.id = ai_agent_knowledge_sources.agent_id AND a.organization_id = ai_agent_knowledge_sources.organization_id)
  AND EXISTS (SELECT 1 FROM public.knowledge_sources ks WHERE ks.id = ai_agent_knowledge_sources.knowledge_source_id AND ks.organization_id = ai_agent_knowledge_sources.organization_id)
);

-- 3. Restrict self-insert into organization_members to true bootstrap only
DROP POLICY IF EXISTS "members self insert on new org" ON public.organization_members;
CREATE POLICY "members insert: bootstrap or by admin"
ON public.organization_members
FOR INSERT
TO authenticated
WITH CHECK (
  -- Owner/admin adding any member
  public.has_org_role(organization_id, auth.uid(), ARRAY['owner'::member_role, 'admin'::member_role])
  OR (
    -- Self-insert only when bootstrapping a newly created org (creator, no existing members)
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.organizations o
      WHERE o.id = organization_members.organization_id
        AND o.created_by = auth.uid()
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.organization_members m
      WHERE m.organization_id = organization_members.organization_id
    )
  )
);
