import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { AI_AGENTS } from "@/lib/mock-data";
import { Plus, Sparkles, MoreHorizontal, Play } from "lucide-react";

export const Route = createFileRoute("/app/ai-agents")({
  head: () => ({ meta: [{ title: "AI Agents — OpsPilot" }] }),
  component: Agents,
});

const STATUS: Record<string, string> = {
  Active: "bg-success/15 text-success",
  Testing: "bg-warning/15 text-warning",
  Draft: "bg-muted text-muted-foreground",
  Paused: "bg-muted text-muted-foreground",
};

function Agents() {
  return (
    <AppShell title="AI Agents" subtitle="4 agents · 74% avg resolution rate"
      actions={<Button size="sm" className="gap-1"><Plus className="h-3.5 w-3.5" /> New agent</Button>}>
      <div className="p-6 max-w-[1600px] space-y-4">
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {AI_AGENTS.map((a) => (
            <div key={a.id} className="rounded-xl border border-border bg-surface overflow-hidden hover:border-primary/40 transition-colors">
              <div className="p-5 bg-gradient-to-br from-primary/10 to-transparent">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div className="h-11 w-11 rounded-xl bg-gradient-to-br from-primary to-chart-4 flex items-center justify-center text-primary-foreground font-semibold">{a.initials}</div>
                    <div>
                      <div className="font-semibold flex items-center gap-1.5">{a.name} <Sparkles className="h-3 w-3 text-primary" /></div>
                      <div className="text-xs text-muted-foreground">{a.role}</div>
                    </div>
                  </div>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full ${STATUS[a.status]}`}>{a.status}</span>
                </div>
                <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                  <div><div className="font-display text-lg font-semibold">{a.resolution}%</div><div className="text-[10px] text-muted-foreground uppercase">Resolution</div></div>
                  <div><div className="font-display text-lg font-semibold">{a.handled.toLocaleString()}</div><div className="text-[10px] text-muted-foreground uppercase">Handled</div></div>
                  <div><div className="font-display text-lg font-semibold">{a.csat || "—"}</div><div className="text-[10px] text-muted-foreground uppercase">CSAT</div></div>
                </div>
              </div>
              <div className="p-4 border-t border-border flex items-center justify-between">
                <div className="text-xs text-muted-foreground">
                  {a.channels.length > 0 ? a.channels.join(" · ") : "No channels yet"}
                </div>
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="sm" className="h-7 gap-1"><Play className="h-3 w-3" /> Test</Button>
                  <Button variant="ghost" size="icon" className="h-7 w-7"><MoreHorizontal className="h-3.5 w-3.5" /></Button>
                </div>
              </div>
            </div>
          ))}
          <button className="rounded-xl border border-dashed border-border hover:border-primary/40 hover:bg-primary/5 p-8 flex flex-col items-center justify-center gap-2 text-muted-foreground transition-colors">
            <div className="h-11 w-11 rounded-xl bg-accent flex items-center justify-center"><Plus className="h-5 w-5" /></div>
            <div className="text-sm font-medium">Create AI agent</div>
            <div className="text-xs">Specialized agent with its own knowledge and permissions</div>
          </button>
        </div>
      </div>
    </AppShell>
  );
}
