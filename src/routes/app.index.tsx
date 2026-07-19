import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentOrg, useAuth } from "@/lib/auth";
import { Card, CardContent } from "@/components/ui/card";
import { Inbox, Ticket, Users, AlertTriangle, Clock, Sparkles } from "lucide-react";
import { relativeTime } from "@/lib/format";
import { Link } from "@tanstack/react-router";

export const Route = createFileRoute("/app/")({
  head: () => ({ meta: [{ title: "Home — OpsPilot" }] }),
  component: Home,
});

function Kpi({ label, value, icon: Icon, hint, tone = "default" }: { label: string; value: string | number; icon: typeof Inbox; hint?: string; tone?: "default" | "warn" | "danger" }) {
  const toneCls = tone === "danger" ? "text-danger" : tone === "warn" ? "text-warning" : "text-foreground";
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center justify-between">
          <span className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</span>
          <Icon className="h-4 w-4 text-muted-foreground" />
        </div>
        <div className={`mt-2 font-display text-2xl font-semibold ${toneCls}`}>{value}</div>
        {hint && <div className="text-[11px] text-muted-foreground mt-1">{hint}</div>}
      </CardContent>
    </Card>
  );
}

function Home() {
  const { orgId, membership } = useCurrentOrg();
  const { profile } = useAuth();

  const { data: metrics, isLoading } = useQuery({
    queryKey: ["home-metrics", orgId],
    enabled: !!orgId,
    queryFn: async () => {
      const [open, unassigned, waiting, ticketsOpen, ticketsUrgent, customers] = await Promise.all([
        supabase.from("conversations").select("id", { count: "exact", head: true }).eq("organization_id", orgId!).in("status", ["open", "pending"]),
        supabase.from("conversations").select("id", { count: "exact", head: true }).eq("organization_id", orgId!).in("status", ["open", "pending"]).is("assigned_user_id", null).is("assigned_team_id", null),
        supabase.from("conversations").select("id", { count: "exact", head: true }).eq("organization_id", orgId!).eq("status", "pending"),
        supabase.from("tickets").select("id", { count: "exact", head: true }).eq("organization_id", orgId!).in("status", ["open", "in_progress", "waiting_customer", "waiting_internal"]),
        supabase.from("tickets").select("id", { count: "exact", head: true }).eq("organization_id", orgId!).eq("priority", "urgent").in("status", ["open", "in_progress"]),
        supabase.from("customers").select("id", { count: "exact", head: true }).eq("organization_id", orgId!),
      ]);
      return {
        open: open.count ?? 0,
        unassigned: unassigned.count ?? 0,
        waiting: waiting.count ?? 0,
        ticketsOpen: ticketsOpen.count ?? 0,
        ticketsUrgent: ticketsUrgent.count ?? 0,
        customers: customers.count ?? 0,
      };
    },
  });

  const { data: recent } = useQuery({
    queryKey: ["home-recent", orgId],
    enabled: !!orgId,
    queryFn: async () => {
      const { data } = await supabase.from("conversations")
        .select("id, subject, last_message_preview, last_message_at, status, priority, customers(full_name)")
        .eq("organization_id", orgId!)
        .order("last_message_at", { ascending: false })
        .limit(8);
      return data ?? [];
    },
  });

  return (
    <AppShell title={`Good ${greet()}, ${profile?.full_name?.split(" ")[0] ?? "there"}`} subtitle={membership?.organizations.name}>
      <div className="p-6 max-w-[1400px] space-y-6">
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          <Kpi label="Open" value={isLoading ? "—" : metrics!.open} icon={Inbox} />
          <Kpi label="Unassigned" value={isLoading ? "—" : metrics!.unassigned} icon={AlertTriangle} tone={metrics && metrics.unassigned > 0 ? "warn" : "default"} />
          <Kpi label="Waiting" value={isLoading ? "—" : metrics!.waiting} icon={Clock} />
          <Kpi label="Open tickets" value={isLoading ? "—" : metrics!.ticketsOpen} icon={Ticket} />
          <Kpi label="Urgent" value={isLoading ? "—" : metrics!.ticketsUrgent} icon={AlertTriangle} tone={metrics && metrics.ticketsUrgent > 0 ? "danger" : "default"} />
          <Kpi label="Customers" value={isLoading ? "—" : metrics!.customers} icon={Users} />
        </div>

        <div className="grid lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 rounded-xl border border-border bg-surface">
            <div className="px-4 py-3 border-b border-border flex items-center justify-between">
              <div className="text-sm font-medium">Recent conversations</div>
              <Link to="/app/inbox" search={{ c: undefined, f: undefined }} className="text-xs text-muted-foreground hover:text-foreground">Open inbox →</Link>
            </div>
            <div className="divide-y divide-border">
              {(recent ?? []).length === 0 && <div className="p-8 text-center text-sm text-muted-foreground">No conversations yet.</div>}
              {(recent ?? []).map((c) => (
                <Link key={c.id} to="/app/inbox" search={{ c: c.id } as never} className="flex items-center gap-3 px-4 py-3 hover:bg-accent/30">
                  <div className="h-8 w-8 rounded-full bg-gradient-to-br from-chart-4 to-primary flex items-center justify-center text-[11px] font-semibold text-primary-foreground">
                    {(c.customers?.full_name ?? "?").slice(0, 2).toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-medium truncate">{c.customers?.full_name ?? "Unknown"}</span>
                      <span className="text-[11px] text-muted-foreground">· {c.subject ?? "(no subject)"}</span>
                    </div>
                    <div className="text-[12px] text-muted-foreground truncate">{c.last_message_preview}</div>
                  </div>
                  <div className="text-[11px] text-muted-foreground shrink-0">{relativeTime(c.last_message_at)}</div>
                </Link>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-surface p-4">
            <div className="flex items-center gap-2 mb-3"><Sparkles className="h-4 w-4 text-primary" /><span className="text-sm font-medium">AI performance</span></div>
            <p className="text-xs text-muted-foreground mb-4">AI operations metrics appear once agents start handling conversations.</p>
            <div className="space-y-3 text-xs">
              <div className="flex justify-between"><span className="text-muted-foreground">Resolution rate</span><span className="text-muted-foreground">— demo</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Deflection</span><span className="text-muted-foreground">— demo</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Avg. handle time</span><span className="text-muted-foreground">— demo</span></div>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}

function greet() {
  const h = new Date().getHours();
  if (h < 12) return "morning";
  if (h < 18) return "afternoon";
  return "evening";
}
