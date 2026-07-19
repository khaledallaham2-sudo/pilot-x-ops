import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AppShell } from "@/components/app-shell";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentOrg } from "@/lib/auth";
import { Sparkles, AlertTriangle, ThumbsUp, ThumbsDown, MessageSquare, DollarSign, TrendingUp } from "lucide-react";
import { relativeTime } from "@/lib/format";

export const Route = createFileRoute("/app/ai-operations")({
  head: () => ({ meta: [{ title: "AI Operations — OpsPilot" }] }),
  component: AIOps,
});

function AIOps() {
  const { orgId } = useCurrentOrg();

  const { data: kpis } = useQuery({
    queryKey: ["ai-ops-kpis", orgId], enabled: !!orgId,
    queryFn: async () => {
      const since = new Date(Date.now() - 7 * 86400_000).toISOString();
      const [{ data: interactions }, { data: escalations }, { data: usage }, { data: feedback }] = await Promise.all([
        supabase.from("ai_interactions").select("id, confidence, escalation_triggered, kind").eq("organization_id", orgId!).gte("created_at", since),
        supabase.from("ai_escalations").select("id, reason").eq("organization_id", orgId!).gte("created_at", since),
        supabase.from("ai_usage_records").select("estimated_cost, total_tokens").eq("organization_id", orgId!).gte("created_at", since),
        supabase.from("ai_feedback").select("outcome").eq("organization_id", orgId!).gte("created_at", since),
      ]);
      const totalInteractions = interactions?.length ?? 0;
      const avgConf = interactions && interactions.length > 0
        ? interactions.filter((i) => i.confidence != null).reduce((a, i) => a + (i.confidence ?? 0), 0) / Math.max(1, interactions.filter((i) => i.confidence != null).length)
        : 0;
      const escalated = escalations?.length ?? 0;
      const totalCost = (usage ?? []).reduce((a, u) => a + Number(u.estimated_cost ?? 0), 0);
      const totalTokens = (usage ?? []).reduce((a, u) => a + Number(u.total_tokens ?? 0), 0);
      const discarded = (feedback ?? []).filter((f) => f.outcome === "discarded").length;
      const accepted = (feedback ?? []).filter((f) => f.outcome === "accepted").length;
      return { totalInteractions, avgConf, escalated, totalCost, totalTokens, discarded, accepted };
    },
  });

  const { data: escalations } = useQuery({
    queryKey: ["ai-escalations", orgId], enabled: !!orgId,
    queryFn: async () => (await supabase.from("ai_escalations").select("id, reason, detail, created_at, conversation_id, resolved_at").eq("organization_id", orgId!).order("created_at", { ascending: false }).limit(15)).data ?? [],
  });

  const { data: reviews } = useQuery({
    queryKey: ["ai-reviews", orgId], enabled: !!orgId,
    queryFn: async () => (await supabase.from("ai_quality_reviews").select("id, trigger, verdict, created_at, conversation_id, reviewed_at").eq("organization_id", orgId!).order("created_at", { ascending: false }).limit(15)).data ?? [],
  });

  const { data: gaps } = useQuery({
    queryKey: ["kn-gaps", orgId], enabled: !!orgId,
    queryFn: async () => (await supabase.from("knowledge_gaps").select("id, normalized_question, suggested_title, frequency, last_seen_at, status").eq("organization_id", orgId!).order("frequency", { ascending: false }).limit(10)).data ?? [],
  });

  const { data: reasons } = useQuery({
    queryKey: ["esc-reasons", orgId], enabled: !!orgId,
    queryFn: async () => {
      const since = new Date(Date.now() - 30 * 86400_000).toISOString();
      const { data } = await supabase.from("ai_escalations").select("reason").eq("organization_id", orgId!).gte("created_at", since);
      const counts = new Map<string, number>();
      (data ?? []).forEach((r) => counts.set(r.reason, (counts.get(r.reason) ?? 0) + 1));
      const total = Array.from(counts.values()).reduce((a, b) => a + b, 0) || 1;
      return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => ({ label: k.replace(/_/g, " "), pct: Math.round((v / total) * 100) }));
    },
  });

  const resolutionRate = kpis && kpis.totalInteractions > 0 ? Math.round(((kpis.totalInteractions - kpis.escalated) / kpis.totalInteractions) * 100) : 0;

  return (
    <AppShell title="AI Operations" subtitle="Last 7 days">
      <div className="p-6 max-w-[1600px] space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
          {[
            { l: "AI interactions", v: kpis?.totalInteractions ?? 0, i: MessageSquare },
            { l: "Resolution rate", v: `${resolutionRate}%`, i: ThumbsUp },
            { l: "Escalations", v: kpis?.escalated ?? 0, i: AlertTriangle },
            { l: "Avg confidence", v: kpis ? kpis.avgConf.toFixed(2) : "—", i: Sparkles },
            { l: "Drafts discarded", v: kpis?.discarded ?? 0, i: ThumbsDown },
            { l: "AI cost (est.)", v: kpis ? `$${kpis.totalCost.toFixed(4)}` : "—", i: DollarSign },
          ].map((k) => (
            <div key={k.l} className="rounded-xl border border-border bg-surface p-4">
              <div className="flex items-center justify-between">
                <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{k.l}</div>
                <k.i className="h-3.5 w-3.5 text-primary" />
              </div>
              <div className="mt-2 font-display text-2xl font-semibold">{k.v}</div>
            </div>
          ))}
        </div>

        <div className="grid lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 rounded-xl border border-border bg-surface p-5">
            <div className="text-sm font-medium mb-1">Recent escalations</div>
            <div className="text-xs text-muted-foreground mb-4">Conversations the AI handed off to a human</div>
            <div className="space-y-2">
              {(escalations ?? []).length === 0 && <div className="text-xs text-muted-foreground py-8 text-center">No escalations yet.</div>}
              {(escalations ?? []).map((e) => (
                <div key={e.id} className="p-3 rounded-lg border border-border">
                  <div className="flex items-start gap-3">
                    <div className="flex-1">
                      <div className="text-[13px]">{e.detail ?? "(no detail)"}</div>
                      <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                        <span className="capitalize">{e.reason?.replace(/_/g, " ")}</span>
                        <span>· {relativeTime(e.created_at)}</span>
                      </div>
                    </div>
                    <span className={`text-[10px] px-2 py-0.5 rounded shrink-0 ${e.resolved_at ? "bg-success/15 text-success" : "bg-warning/15 text-warning"}`}>
                      {e.resolved_at ? "Resolved" : "Open"}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <div className="rounded-xl border border-border bg-surface p-5">
              <div className="text-sm font-medium mb-3 flex items-center gap-2"><TrendingUp className="h-3.5 w-3.5 text-primary" /> Top escalation reasons</div>
              <div className="space-y-2 text-xs">
                {(reasons ?? []).length === 0 && <div className="text-muted-foreground">No data yet.</div>}
                {(reasons ?? []).map((r) => (
                  <div key={r.label}>
                    <div className="flex justify-between mb-1"><span className="capitalize">{r.label}</span><span className="text-muted-foreground">{r.pct}%</span></div>
                    <div className="h-1.5 bg-muted rounded-full overflow-hidden"><div className="h-full bg-primary" style={{ width: `${r.pct}%` }} /></div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-border bg-surface p-5">
              <div className="text-sm font-medium mb-3">Quality review queue</div>
              <div className="space-y-2">
                {(reviews ?? []).length === 0 && <div className="text-xs text-muted-foreground">No items to review.</div>}
                {(reviews ?? []).map((r) => (
                  <div key={r.id} className="text-xs flex items-center gap-2">
                    <span className="capitalize flex-1 truncate">{r.trigger?.replace(/_/g, " ")}</span>
                    <span className="text-muted-foreground">{relativeTime(r.created_at)}</span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded ${!r.reviewed_at ? "bg-warning/15 text-warning" : "bg-success/15 text-success"}`}>{r.reviewed_at ? (r.verdict ?? "reviewed") : "pending"}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-surface p-5">
          <div className="flex items-center gap-2 mb-4"><AlertTriangle className="h-4 w-4 text-warning" /><div className="text-sm font-medium">Knowledge gaps</div></div>
          <div className="grid md:grid-cols-2 gap-3">
            {(gaps ?? []).length === 0 && <div className="text-xs text-muted-foreground col-span-2">The AI hasn't reported any gaps yet.</div>}
            {(gaps ?? []).map((g) => (
              <div key={g.id} className="p-3 rounded-lg bg-muted/40 border border-border">
                <div className="text-[13px]">{g.suggested_title ?? g.normalized_question}</div>
                <div className="text-[11px] text-muted-foreground mt-1">{g.frequency} asks · last {relativeTime(g.last_seen_at)}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
