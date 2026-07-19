import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { Sparkles, Activity, AlertTriangle, ThumbsUp, ThumbsDown, MessageSquare } from "lucide-react";
import { AI_AGENTS, KNOWLEDGE_GAPS } from "@/lib/mock-data";

export const Route = createFileRoute("/app/ai-operations")({
  head: () => ({ meta: [{ title: "AI Operations — OpsPilot" }] }),
  component: AIOps,
});

const REVIEW_QUEUE = [
  { q: "How do I connect Shopify subscription plans?", agent: "Alex", outcome: "Escalated", reason: "Low confidence 0.42", csat: null },
  { q: "Where can I find my invoice history?", agent: "Alex", outcome: "Resolved", reason: "High confidence", csat: 5 },
  { q: "Refund not received after 10 days", agent: "Maya", outcome: "Human corrected", reason: "Incorrect policy quoted", csat: 3 },
  { q: "SLA on enterprise webhooks?", agent: "Nova", outcome: "Escalated", reason: "Knowledge gap", csat: null },
  { q: "Can I bulk update customer tags?", agent: "Alex", outcome: "Escalated", reason: "Feature not documented", csat: null },
];

function AIOps() {
  return (
    <AppShell title="AI Operations" subtitle="What your AI team is doing right now">
      <div className="p-6 max-w-[1600px] space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {[
            { l: "AI conversations today", v: "1,284", i: MessageSquare },
            { l: "AI resolved", v: "74%", i: ThumbsUp },
            { l: "Human escalations", v: "18%", i: AlertTriangle },
            { l: "Avg confidence", v: "0.82", i: Sparkles },
            { l: "Human corrections", v: "8%", i: ThumbsDown },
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
            <div className="text-sm font-medium mb-1">Quality review queue</div>
            <div className="text-xs text-muted-foreground mb-4">Conversations flagged for manager review</div>
            <div className="space-y-2">
              {REVIEW_QUEUE.map((r, i) => (
                <div key={i} className="p-3 rounded-lg border border-border hover:border-primary/30 cursor-pointer">
                  <div className="flex items-start gap-3">
                    <div className="flex-1">
                      <div className="text-[13px]">{r.q}</div>
                      <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                        <span className="flex items-center gap-1"><Sparkles className="h-2.5 w-2.5" />{r.agent}</span>
                        · <span>{r.reason}</span>
                        {r.csat && <span>· CSAT {r.csat}/5</span>}
                      </div>
                    </div>
                    <span className={`text-[10px] px-2 py-0.5 rounded shrink-0 ${
                      r.outcome === "Resolved" ? "bg-success/15 text-success" :
                      r.outcome === "Escalated" ? "bg-warning/15 text-warning" :
                      "bg-destructive/15 text-destructive"
                    }`}>{r.outcome}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <div className="rounded-xl border border-border bg-surface p-5">
              <div className="text-sm font-medium mb-3">Top escalation reasons</div>
              <div className="space-y-2 text-xs">
                {[["Billing questions", 32], ["Low confidence", 28], ["VIP customer", 18], ["Technical bugs", 12], ["Refund policy", 10]].map(([l, v]) => (
                  <div key={l as string}>
                    <div className="flex justify-between mb-1"><span>{l}</span><span className="text-muted-foreground">{v}%</span></div>
                    <div className="h-1.5 bg-muted rounded-full overflow-hidden"><div className="h-full bg-primary" style={{ width: `${v}%` }} /></div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-border bg-surface p-5">
              <div className="text-sm font-medium mb-3">Agent performance</div>
              <div className="space-y-2">
                {AI_AGENTS.filter((a) => a.status === "Active").map((a) => (
                  <div key={a.id} className="flex items-center gap-2 text-xs">
                    <div className="h-6 w-6 rounded-md bg-primary/15 text-primary flex items-center justify-center text-[9px] font-semibold">{a.initials}</div>
                    <div className="flex-1">{a.name}</div>
                    <div className="text-muted-foreground">{a.resolution}%</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-surface p-5">
          <div className="flex items-center gap-2 mb-4"><Activity className="h-4 w-4 text-primary" /><div className="text-sm font-medium">Active knowledge gaps</div></div>
          <div className="grid md:grid-cols-2 gap-3">
            {KNOWLEDGE_GAPS.map((g, i) => (
              <div key={i} className="p-3 rounded-lg bg-muted/40 border border-border">
                <div className="text-[13px]">{g.question}</div>
                <div className="text-[11px] text-muted-foreground mt-1">{g.frequency} asks · last {g.lastAsked}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
