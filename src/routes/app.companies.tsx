import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { COMPANIES } from "@/lib/mock-data";
import { Plus, Building2 } from "lucide-react";

export const Route = createFileRoute("/app/companies")({
  head: () => ({ meta: [{ title: "Companies — OpsPilot" }] }),
  component: Companies,
});

function Companies() {
  return (
    <AppShell title="Companies" subtitle="1,284 companies"
      actions={<Button size="sm" className="gap-1"><Plus className="h-3.5 w-3.5" /> New company</Button>}>
      <div className="p-6 max-w-[1600px] space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
          {COMPANIES.map((c) => (
            <div key={c.id} className="rounded-xl border border-border bg-surface p-5 hover:border-primary/30 cursor-pointer transition-colors">
              <div className="flex items-start gap-3">
                <div className="h-10 w-10 rounded-lg bg-gradient-to-br from-chart-4 to-primary flex items-center justify-center text-primary-foreground"><Building2 className="h-5 w-5" /></div>
                <div className="flex-1 min-w-0">
                  <div className="font-medium truncate">{c.name}</div>
                  <div className="text-xs text-muted-foreground">{c.domain}</div>
                </div>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/15 text-primary">{c.plan}</span>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                <div><div className="text-lg font-semibold">{c.customers}</div><div className="text-[10px] text-muted-foreground uppercase">Customers</div></div>
                <div><div className="text-lg font-semibold">{c.conversations}</div><div className="text-[10px] text-muted-foreground uppercase">Convos</div></div>
                <div><div className="text-lg font-semibold">{c.tickets}</div><div className="text-[10px] text-muted-foreground uppercase">Tickets</div></div>
              </div>
              <div className="mt-4 pt-3 border-t border-border flex items-center justify-between text-xs text-muted-foreground">
                <span>{c.industry} · {c.country}</span>
                <span>{c.owner}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
