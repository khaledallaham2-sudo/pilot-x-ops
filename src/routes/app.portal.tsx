import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Globe, Palette, MessageSquare } from "lucide-react";

export const Route = createFileRoute("/app/portal")({
  head: () => ({ meta: [{ title: "Customer Portal — OpsPilot" }] }),
  component: Portal,
});

function Portal() {
  return (
    <AppShell title="Customer Portal" subtitle="A branded help center your customers will love"
      actions={<Button size="sm">Publish</Button>}>
      <div className="p-6 max-w-[1400px] grid lg:grid-cols-[380px_1fr] gap-6">
        <div className="space-y-5">
          <div className="rounded-xl border border-border bg-surface p-5 space-y-4">
            <div className="text-sm font-medium flex items-center gap-2"><Palette className="h-4 w-4" /> Branding</div>
            <div className="space-y-2"><Label>Company name</Label><Input defaultValue="Northstar Commerce" /></div>
            <div className="space-y-2"><Label>Brand color</Label><div className="flex gap-2"><Input defaultValue="#7C6FF7" /><div className="h-9 w-9 rounded-md bg-primary shrink-0" /></div></div>
            <div className="space-y-2"><Label>Welcome text</Label><Input defaultValue="How can we help you today?" /></div>
          </div>
          <div className="rounded-xl border border-border bg-surface p-5 space-y-4">
            <div className="text-sm font-medium flex items-center gap-2"><Globe className="h-4 w-4" /> Domain</div>
            <div className="space-y-2"><Label>Portal URL</Label><Input defaultValue="help.northstar.co" /></div>
            <div className="text-[11px] text-muted-foreground">Custom domain requires DNS configuration.</div>
          </div>
          <div className="rounded-xl border border-border bg-surface p-5 space-y-3">
            <div className="text-sm font-medium flex items-center gap-2"><MessageSquare className="h-4 w-4" /> Features</div>
            {["Submit ticket", "View ticket history", "Search knowledge base", "Live chat"].map((f) => (
              <label key={f} className="flex items-center gap-2 text-sm"><input type="checkbox" defaultChecked className="rounded" />{f}</label>
            ))}
          </div>
        </div>

        <div>
          <div className="text-xs uppercase tracking-widest text-muted-foreground mb-3">Live preview</div>
          <div className="rounded-xl border border-border bg-white text-slate-900 overflow-hidden shadow-2xl">
            <div className="h-14 border-b border-slate-200 flex items-center px-6 gap-3">
              <div className="h-7 w-7 rounded-lg bg-gradient-to-br from-primary to-chart-4" />
              <span className="font-semibold">Northstar Help Center</span>
              <div className="ml-auto flex items-center gap-4 text-sm text-slate-500">
                <span>Tickets</span><span>Knowledge</span><span>Contact</span>
                <button className="px-3 py-1 rounded-md bg-slate-900 text-white text-xs">Sign in</button>
              </div>
            </div>
            <div className="bg-gradient-to-br from-primary/10 to-chart-4/10 p-12 text-center">
              <h2 className="text-3xl font-semibold tracking-tight">How can we help you today?</h2>
              <div className="mt-6 max-w-xl mx-auto"><input placeholder="Search for answers…" className="w-full h-11 px-4 rounded-lg border border-slate-300 bg-white" /></div>
            </div>
            <div className="p-8 grid grid-cols-3 gap-4">
              {[["Orders & shipping", "12 articles"], ["Billing & refunds", "8 articles"], ["Account settings", "15 articles"]].map(([t, s]) => (
                <div key={t as string} className="p-4 border border-slate-200 rounded-lg">
                  <div className="text-sm font-semibold">{t}</div>
                  <div className="text-xs text-slate-500 mt-1">{s}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
