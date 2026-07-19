// Server-only. Verifies that a referenced entity belongs to the caller's
// organization. Returns true/false rather than the row so cross-org
// existence is never leaked to the caller.
import type { AuthenticatedKey } from "@/lib/api-keys/authenticate.server";

type Table = "customers" | "companies" | "conversations" | "tickets" | "tasks" | "teams" | "ai_agents" | "tags" | "organization_members";

export async function belongsToOrg(
  table: Table,
  id: string,
  auth: AuthenticatedKey,
  idColumn: string = "id",
): Promise<boolean> {
  if (!id) return false;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from(table)
    .select("organization_id")
    .eq(idColumn, id)
    .maybeSingle();
  return !!data && (data as any).organization_id === auth.organizationId;
}

export async function memberBelongsToOrg(userId: string, auth: AuthenticatedKey): Promise<boolean> {
  if (!userId) return false;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("organization_members")
    .select("user_id")
    .eq("organization_id", auth.organizationId)
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();
  return !!data;
}
