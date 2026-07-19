// Server functions for the Developer hub overview + integrations status.
// Reads are RLS-scoped by the authenticated session (context.supabase).
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function assertMember(ctx: { supabase: any; userId: string }, orgId: string) {
  const { data } = await ctx.supabase
    .from("organization_members")
    .select("role, status")
    .eq("organization_id", orgId)
    .eq("user_id", ctx.userId)
    .eq("status", "active")
    .maybeSingle();
  if (!data) throw new Error("Not a member of organization");
  return data.role as string;
}

/**
 * Developer overview counters. Only aggregate counts and non-secret
 * signals are returned — never key hashes, signing secrets, tokens, or
 * plaintext of any credential. Callable by any active member; keys/webhooks
 * management still requires admin roles at their own endpoints.
 */
export const developerOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { organization_id: string }) => {
    if (!d?.organization_id) throw new Error("organization_id required");
    return d;
  })
  .handler(async ({ data, context }) => {
    await assertMember(context, data.organization_id);
    const org = data.organization_id;
    const sb = context.supabase;
    const dayAgo = new Date(Date.now() - 86_400_000).toISOString();
    const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();

    const [keys, endpoints, recentFailures, apiUsage, subs, invocations] = await Promise.all([
      sb.from("api_keys").select("id, name, status, last_used_at", { count: "exact" })
        .eq("organization_id", org).eq("status", "active").limit(5).order("last_used_at", { ascending: false, nullsFirst: false }),
      sb.from("webhook_endpoints").select("id, name, url, status, health_state, consecutive_failures, last_success_at, last_failure_at")
        .eq("organization_id", org).order("created_at", { ascending: false }).limit(50),
      sb.from("webhook_deliveries").select("id, event_type, status, last_http_status, created_at, endpoint_id")
        .eq("organization_id", org).in("status", ["failed", "dead"]).gte("created_at", weekAgo)
        .order("created_at", { ascending: false }).limit(10),
      sb.from("api_rate_limits").select("count", { count: "exact", head: true })
        .eq("organization_id", org).gte("window_start", dayAgo),
      sb.from("webhook_subscriptions").select("endpoint_id, event_type")
        .eq("organization_id", org),
      sb.from("ai_interactions").select("id", { count: "exact", head: true })
        .eq("organization_id", org).eq("kind", "api_invoke").gte("created_at", weekAgo),
    ]);

    const endpointRows = (endpoints.data ?? []) as any[];
    const subMap: Record<string, number> = {};
    for (const s of (subs.data ?? []) as any[]) subMap[s.endpoint_id] = (subMap[s.endpoint_id] ?? 0) + 1;
    return {
      keys: {
        active_count: keys.count ?? 0,
        recent: (keys.data ?? []).map((k: any) => ({
          id: k.id, name: k.name, last_used_at: k.last_used_at,
        })),
      },
      webhooks: {
        endpoints: endpointRows.map((e: any) => ({
          id: e.id, name: e.name, url: e.url, status: e.status,
          health_state: e.health_state, consecutive_failures: e.consecutive_failures,
          last_success_at: e.last_success_at, last_failure_at: e.last_failure_at,
          subscription_count: subMap[e.id] ?? 0,
        })),
        healthy_count: endpointRows.filter(e => e.health_state === "healthy").length,
        failing_count: endpointRows.filter(e => e.health_state === "failing").length,
        recent_failures: (recentFailures.data ?? []).map((d: any) => ({
          id: d.id, event_type: d.event_type, status: d.status,
          last_http_status: d.last_http_status, created_at: d.created_at,
          endpoint_id: d.endpoint_id,
        })),
      },
      api: {
        requests_last_24h: apiUsage.count ?? 0,
        ai_invocations_last_7d: invocations.count ?? 0,
      },
    };
  });

/**
 * Aggregate signals for the Integrations marketplace status resolver.
 * Never returns credential material. Members-only.
 */
export const integrationsStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { organization_id: string }) => {
    if (!d?.organization_id) throw new Error("organization_id required");
    return d;
  })
  .handler(async ({ data, context }) => {
    await assertMember(context, data.organization_id);
    const sb = context.supabase;
    const org = data.organization_id;
    const [channels, endpoints, keys] = await Promise.all([
      sb.from("channel_accounts").select("id, kind, status")
        .eq("organization_id", org),
      sb.from("webhook_endpoints").select("id, status, health_state, url")
        .eq("organization_id", org),
      sb.from("api_keys").select("id").eq("organization_id", org).eq("status", "active").limit(1),
    ]);
    const chRows = (channels.data ?? []) as any[];
    const epRows = (endpoints.data ?? []) as any[];
    const byKind = (kind: string) => chRows.filter(c => c.kind === kind);
    const healthyByKind = (kind: string) => byKind(kind).some(c => c.status === "active");
    const failingByKind = (kind: string) => byKind(kind).some(c => c.status === "needs_attention");
    return {
      email: { count: byKind("email").length, healthy: healthyByKind("email"), failing: failingByKind("email") },
      chat:  { count: byKind("chat").length,  healthy: healthyByKind("chat"),  failing: failingByKind("chat") },
      portal:{ count: byKind("customer_portal").length, healthy: healthyByKind("customer_portal"), failing: failingByKind("customer_portal") },
      webhooks: {
        count: epRows.length,
        healthy: epRows.some(e => e.health_state === "healthy" && e.status === "active"),
        failing: epRows.some(e => e.health_state === "failing"),
        // n8n heuristic: url host matches an n8n cloud/self-hosted domain
        n8n_like: epRows.some(e => /n8n\.cloud|\/webhook\//i.test(String(e.url ?? ""))),
      },
      api_keys: { count: keys.data?.length ?? 0 },
    };
  });
