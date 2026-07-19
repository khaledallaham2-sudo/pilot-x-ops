import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TICKETS } from "@/lib/mock-data";
import { Plus, Search, Filter } from "lucide-react";

export const Route = createFileRoute("/app/tickets")({
  head: () => ({ meta: [{ title: "Tickets — OpsPilot" }] }),
  component: Tickets,
});

const STATUS_COLOR: Record<string, string> = {
  "Open": "bg-info/15 text-info",
  "In Progress": "bg-primary/15 text-primary",
  "Waiting on Customer": "bg-warning/15 text-warning",
  "Resolved": "bg-success/15 text-success",
};
const PRIO_COLOR: Record<string, string> = {
  "Urgent": "bg-destructive/15 text-destructive",
  "High": "bg-warning/15 text-warning",
  "Normal": "bg-muted text-muted-foreground",
  "Low": "bg-muted text-muted-foreground",
};

function Tickets() {
  return (
    <AppShell title="Tickets" subtitle="42 open · 7 urgent · 3 overdue"
      actions={<Button size="sm" className="gap-1"><Plus className="h-3.5 w-3.5" /> New ticket</Button>}>
      <div className="p-6 max-w-[1600px] space-y-4">
        <div className="flex items-center gap-2 border-b border-border pb-3">
          {["All", "My tickets", "Unassigned", "Urgent", "Overdue", "Recently updated", "Resolved"].map((v, i) => (
            <button key={v} className={`text-[13px] px-2.5 py-1 rounded-md ${i === 0 ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/60"}`}>{v}</button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input placeholder="Search tickets…" className="pl-8 h-9" />
          </div>
          <Button variant="outline" size="sm" className="gap-1.5"><Filter className="h-3.5 w-3.5" /> Filter</Button>
        </div>
        <div className="rounded-xl border border-border bg-surface overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium">Ticket</th>
                <th className="text-left px-4 py-2.5 font-medium">Customer</th>
                <th className="text-left px-4 py-2.5 font-medium">Assignee</th>
                <th className="text-left px-4 py-2.5 font-medium">Status</th>
                <th className="text-left px-4 py-2.5 font-medium">Priority</th>
                <th className="text-left px-4 py-2.5 font-medium">Created</th>
                <th className="text-left px-4 py-2.5 font-medium">Due</th>
              </tr>
            </thead>
            <tbody>
              {TICKETS.map((t) => (
                <tr key={t.id} className="border-t border-border hover:bg-accent/30 cursor-pointer">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-muted-foreground">{t.id}</span>
                      {t.sla === "at-risk" && <span className="h-1.5 w-1.5 rounded-full bg-warning" />}
                      {t.sla === "breached" && <span className="h-1.5 w-1.5 rounded-full bg-destructive" />}
                    </div>
                    <div className="text-[13px] mt-0.5">{t.title}</div>
                  </td>
                  <td className="px-4 py-3 text-[13px]"><div>{t.customer}</div><div className="text-[11px] text-muted-foreground">{t.company}</div></td>
                  <td className="px-4 py-3 text-[13px]">{t.assignee}</td>
                  <td className="px-4 py-3"><span className={`text-[11px] px-2 py-0.5 rounded ${STATUS_COLOR[t.status] || "bg-muted"}`}>{t.status}</span></td>
                  <td className="px-4 py-3"><span className={`text-[11px] px-2 py-0.5 rounded ${PRIO_COLOR[t.priority]}`}>{t.priority}</span></td>
                  <td className="px-4 py-3 text-[12px] text-muted-foreground">{t.created}</td>
                  <td className="px-4 py-3 text-[12px] text-muted-foreground">{t.due}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
