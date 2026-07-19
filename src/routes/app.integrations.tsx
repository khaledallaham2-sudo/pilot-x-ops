import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { INTEGRATIONS } from "@/lib/mock-data";
import { Puzzle } from "lucide-react";

export const Route = createFileRoute("/app/integrations")({
  head: () => ({ meta: [{ title: "Integrations — OpsPilot" }] }),
  component: Integrations,
});

function Integrations() {
  const cats = Array.from(new Set(INTEGRATIONS.map((i) => i.category)));
  return (
    <AppShell title="Integrations" subtitle={`${INTEGRATIONS.filter((i) => i.connected).length} connected · ${INTEGRATIONS.length} available`}>
      <div className="p-6 max-w-[1600px] space-y-6">
        {cats.map((cat) => (
          <div key={cat}>
            <div className="text-xs uppercase tracking-widest text-muted-foreground mb-3">{cat}</div>
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
              {INTEGRATIONS.filter((i) => i.category === cat).map((i) => (
                <div key={i.name} className="rounded-xl border border-border bg-surface p-4 flex items-start gap-3">
                  <div className="h-10 w-10 rounded-lg bg-accent flex items-center justify-center shrink-0"><Puzzle className="h-4 w-4 text-muted-foreground" /></div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <div className="text-sm font-medium">{i.name}</div>
                      {i.connected && <span className="text-[10px] px-1.5 py-0.5 rounded bg-success/15 text-success">Connected</span>}
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5">{i.description}</div>
                    <Button variant={i.connected ? "outline" : "default"} size="sm" className="mt-3 h-7 text-xs">{i.connected ? "Configure" : "Connect"}</Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </AppShell>
  );
}
