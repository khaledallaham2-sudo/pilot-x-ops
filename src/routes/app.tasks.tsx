import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { TASKS } from "@/lib/mock-data";
import { Plus, CheckSquare, Square } from "lucide-react";

export const Route = createFileRoute("/app/tasks")({
  head: () => ({ meta: [{ title: "Tasks — OpsPilot" }] }),
  component: Tasks,
});

const PRIO: Record<string, string> = { Urgent: "text-destructive", High: "text-warning", Normal: "text-muted-foreground" };

function Tasks() {
  return (
    <AppShell title="Tasks" subtitle="5 open · 1 overdue"
      actions={<Button size="sm" className="gap-1"><Plus className="h-3.5 w-3.5" /> New task</Button>}>
      <div className="p-6 max-w-4xl space-y-4">
        <div className="flex items-center gap-2 border-b border-border pb-3">
          {["My tasks", "All tasks", "Overdue", "Completed"].map((v, i) => (
            <button key={v} className={`text-[13px] px-2.5 py-1 rounded-md ${i === 0 ? "bg-accent" : "text-muted-foreground hover:bg-accent/60"}`}>{v}</button>
          ))}
        </div>
        <div className="rounded-xl border border-border bg-surface">
          {TASKS.map((t, i) => (
            <div key={t.id} className={`flex items-center gap-3 p-4 hover:bg-accent/30 ${i > 0 ? "border-t border-border" : ""}`}>
              <button className="text-muted-foreground hover:text-primary">
                {t.status === "Completed" ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4" />}
              </button>
              <div className="flex-1">
                <div className="text-sm">{t.title}</div>
                <div className="text-[11px] text-muted-foreground mt-0.5">{t.assignee} · Related: {t.related}</div>
              </div>
              <div className={`text-xs ${PRIO[t.priority]}`}>{t.priority}</div>
              <div className={`text-xs ${t.due === "Overdue" ? "text-destructive" : "text-muted-foreground"} w-16 text-right`}>{t.due}</div>
            </div>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
