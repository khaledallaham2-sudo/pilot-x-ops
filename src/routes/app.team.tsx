import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { TEAM } from "@/lib/mock-data";
import { Plus, Mail } from "lucide-react";

export const Route = createFileRoute("/app/team")({
  head: () => ({ meta: [{ title: "Team — OpsPilot" }] }),
  component: Team,
});

const ROLE_COLOR: Record<string, string> = { Owner: "bg-primary/15 text-primary", Admin: "bg-primary/15 text-primary", Manager: "bg-info/15 text-info", Agent: "bg-muted text-muted-foreground", Viewer: "bg-muted text-muted-foreground" };

function Team() {
  return (
    <AppShell title="Team" subtitle="7 members · 3 teams"
      actions={<Button size="sm" className="gap-1"><Plus className="h-3.5 w-3.5" /> Invite member</Button>}>
      <div className="p-6 max-w-[1400px] space-y-4">
        <div className="grid grid-cols-3 gap-3">
          {["Customer Support", "Technical Support", "Billing"].map((t, i) => (
            <div key={t} className="rounded-xl border border-border bg-surface p-4">
              <div className="text-sm font-medium">{t}</div>
              <div className="text-xs text-muted-foreground mt-1">{[3, 2, 1][i]} members · {[12, 7, 3][i]} conversations assigned</div>
            </div>
          ))}
        </div>
        <div className="rounded-xl border border-border bg-surface overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium">Member</th>
                <th className="text-left px-4 py-2.5 font-medium">Role</th>
                <th className="text-left px-4 py-2.5 font-medium">Team</th>
                <th className="text-left px-4 py-2.5 font-medium">Status</th>
                <th className="text-left px-4 py-2.5 font-medium">Assigned</th>
                <th className="text-left px-4 py-2.5 font-medium">Last active</th>
                <th className="w-10"></th>
              </tr>
            </thead>
            <tbody>
              {TEAM.map((m) => (
                <tr key={m.id} className="border-t border-border hover:bg-accent/30">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <div className="relative">
                        <div className="h-7 w-7 rounded-full bg-gradient-to-br from-chart-4 to-primary text-[10px] flex items-center justify-center text-primary-foreground font-semibold">{m.initials}</div>
                        <div className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border border-surface ${m.status === "online" ? "bg-success" : m.status === "away" ? "bg-warning" : "bg-muted-foreground"}`} />
                      </div>
                      <div>
                        <div className="text-[13px]">{m.name}</div>
                        <div className="text-[11px] text-muted-foreground">{m.email}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3"><span className={`text-[11px] px-2 py-0.5 rounded ${ROLE_COLOR[m.role]}`}>{m.role}</span></td>
                  <td className="px-4 py-3 text-[13px]">{m.team}</td>
                  <td className="px-4 py-3 text-[12px] text-muted-foreground capitalize">{m.status}</td>
                  <td className="px-4 py-3 text-[13px]">{m.assigned}</td>
                  <td className="px-4 py-3 text-[12px] text-muted-foreground">{m.lastActive}</td>
                  <td className="px-4 py-3"><Button variant="ghost" size="icon" className="h-7 w-7"><Mail className="h-3.5 w-3.5" /></Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
