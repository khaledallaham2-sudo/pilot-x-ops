import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { AUTOMATIONS } from "@/lib/mock-data";
import { Plus, Zap, Play, Pause, MoreHorizontal, ArrowRight } from "lucide-react";

export const Route = createFileRoute("/app/automations")({
  head: () => ({ meta: [{ title: "Automations — OpsPilot" }] }),
  component: Automations,
});

function Automations() {
  return (
    <AppShell title="Automations" subtitle="6 workflows · 2,983 runs this week"
      actions={<Button size="sm" className="gap-1"><Plus className="h-3.5 w-3.5" /> New automation</Button>}>
      <div className="p-6 max-w-[1600px] space-y-6">
        <div className="rounded-xl border border-border bg-gradient-to-br from-primary/10 via-surface to-surface p-6">
          <div className="flex items-center gap-2 text-xs uppercase tracking-widest text-primary mb-2"><Zap className="h-3.5 w-3.5" /> Templates</div>
          <div className="flex gap-3 overflow-x-auto pb-2">
            {["VIP customer routing", "Urgent message escalation", "After-hours AI takeover", "Negative sentiment alert", "Auto-tag billing questions"].map((t) => (
              <button key={t} className="shrink-0 px-4 py-2.5 rounded-lg bg-surface-elevated border border-border hover:border-primary/40 text-[13px] flex items-center gap-2">
                {t} <ArrowRight className="h-3 w-3 text-muted-foreground" />
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-surface overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium">Name</th>
                <th className="text-left px-4 py-2.5 font-medium">Trigger</th>
                <th className="text-left px-4 py-2.5 font-medium">Status</th>
                <th className="text-left px-4 py-2.5 font-medium">Runs</th>
                <th className="text-left px-4 py-2.5 font-medium">Success</th>
                <th className="text-left px-4 py-2.5 font-medium">Last run</th>
                <th className="w-10"></th>
              </tr>
            </thead>
            <tbody>
              {AUTOMATIONS.map((a) => (
                <tr key={a.id} className="border-t border-border hover:bg-accent/30 cursor-pointer">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <div className="h-7 w-7 rounded-lg bg-primary/15 flex items-center justify-center"><Zap className="h-3.5 w-3.5 text-primary" /></div>
                      <div className="text-[13px]">{a.name}</div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-[12px] text-muted-foreground">{a.trigger}</td>
                  <td className="px-4 py-3">
                    <span className={`text-[11px] px-2 py-0.5 rounded flex items-center gap-1 w-fit ${a.status === "Active" ? "bg-success/15 text-success" : "bg-muted text-muted-foreground"}`}>
                      {a.status === "Active" ? <Play className="h-2.5 w-2.5" /> : <Pause className="h-2.5 w-2.5" />} {a.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-[13px]">{a.runs.toLocaleString()}</td>
                  <td className="px-4 py-3 text-[13px] text-success">{a.success}%</td>
                  <td className="px-4 py-3 text-[12px] text-muted-foreground">{a.lastRun}</td>
                  <td className="px-4 py-3"><Button variant="ghost" size="icon" className="h-7 w-7"><MoreHorizontal className="h-3.5 w-3.5" /></Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
