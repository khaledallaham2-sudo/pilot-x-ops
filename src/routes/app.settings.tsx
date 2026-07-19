import { createFileRoute, Link, Outlet, useRouterState } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useState } from "react";

export const Route = createFileRoute("/app/settings")({
  head: () => ({ meta: [{ title: "Settings — OpsPilot" }] }),
  component: Settings,
});

const NAV = ["General", "Workspace", "Channels", "Inbox", "AI", "Knowledge", "Team", "Roles & permissions", "Notifications", "Business hours", "SLA policies", "Customer portal", "Chat widget", "Integrations", "API keys", "Webhooks", "Billing", "Security", "Audit log", "Data & privacy"];


function Settings() {
  const [active, setActive] = useState("General");
  // When a child route (e.g. /app/settings/api-keys, /app/settings/billing) is
  // active, render the child via <Outlet /> instead of the in-place tab body.
  // Without this the parent Settings component silently swallowed child routes
  // because there was no <Outlet />, and clicking "API keys" etc. from the
  // sidebar looked broken.
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const hasChild = pathname !== "/app/settings" && pathname.startsWith("/app/settings/");
  // Child routes (api-keys, billing, channels, widget) already wrap themselves
  // in <AppShell>, so when one matches we just render <Outlet /> and skip the
  // parent Settings chrome entirely — otherwise we'd get a nested AppShell
  // and the child page would appear to "do nothing" from the sidebar.
  if (hasChild) return <Outlet />;
  return (
    <AppShell title="Settings">


      <div className="grid grid-cols-[240px_1fr] h-full">
        <aside className="border-r border-border p-3 overflow-y-auto">
          {NAV.map((n) => (
            n === "Channels" ? (
              <Link key={n} to="/app/settings/channels" className="block w-full text-left px-2.5 py-1.5 rounded-md text-[13px] text-muted-foreground hover:bg-accent/60">{n}</Link>
            ) : n === "Chat widget" ? (
              <Link key={n} to="/app/settings/widget" className="block w-full text-left px-2.5 py-1.5 rounded-md text-[13px] text-muted-foreground hover:bg-accent/60">{n}</Link>
            ) : n === "API keys" ? (
              <Link key={n} to="/app/settings/api-keys" className="block w-full text-left px-2.5 py-1.5 rounded-md text-[13px] text-muted-foreground hover:bg-accent/60">{n}</Link>
            ) : n === "Webhooks" ? (
              <Link key={n} to="/app/webhooks" className="block w-full text-left px-2.5 py-1.5 rounded-md text-[13px] text-muted-foreground hover:bg-accent/60">{n}</Link>
            ) : n === "Billing" ? (
              <Link key={n} to="/app/settings/billing" className="block w-full text-left px-2.5 py-1.5 rounded-md text-[13px] text-muted-foreground hover:bg-accent/60">{n}</Link>

            ) : (
              <button key={n} onClick={() => setActive(n)} className={`w-full text-left px-2.5 py-1.5 rounded-md text-[13px] ${active === n ? "bg-accent" : "text-muted-foreground hover:bg-accent/60"}`}>{n}</button>
            )
          ))}
        </aside>
        <div className="p-6 max-w-3xl">
          <h2 className="font-display text-2xl font-semibold tracking-tight">{active}</h2>
          <p className="text-sm text-muted-foreground mt-1">Configure your {active.toLowerCase()} settings.</p>
          {active === "General" && (
            <div className="mt-6 space-y-4">
              <div className="rounded-xl border border-border bg-surface p-5 space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2"><Label>Workspace name</Label><Input defaultValue="Northstar Commerce" /></div>
                  <div className="space-y-2"><Label>Industry</Label><Input defaultValue="Retail / DTC" /></div>
                  <div className="space-y-2"><Label>Website</Label><Input defaultValue="northstar.co" /></div>
                  <div className="space-y-2"><Label>Country</Label><Input defaultValue="United States" /></div>
                  <div className="space-y-2"><Label>Timezone</Label><Input defaultValue="America/Los_Angeles" /></div>
                  <div className="space-y-2"><Label>Language</Label><Input defaultValue="English" /></div>
                </div>
                <Button>Save changes</Button>
              </div>
            </div>
          )}
          {active === "Billing" && (
            <div className="mt-6 space-y-4">
              <div className="rounded-xl border border-border bg-gradient-to-br from-primary/10 to-surface p-5">
                <div className="text-xs uppercase tracking-widest text-primary">Current plan</div>
                <div className="mt-1 font-display text-2xl font-semibold">Business · $799/mo</div>
                <div className="text-xs text-muted-foreground mt-1">Renews Feb 12, 2026</div>
                <div className="mt-4 flex gap-2"><Button size="sm">Upgrade to Enterprise</Button><Button size="sm" variant="outline">Manage seats</Button></div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-border bg-surface p-4"><div className="text-xs text-muted-foreground">Seats</div><div className="font-display text-2xl font-semibold">7 / 25</div></div>
                <div className="rounded-xl border border-border bg-surface p-4"><div className="text-xs text-muted-foreground">AI conversations</div><div className="font-display text-2xl font-semibold">12,842 / 50k</div></div>
                <div className="rounded-xl border border-border bg-surface p-4"><div className="text-xs text-muted-foreground">Automation runs</div><div className="font-display text-2xl font-semibold">2,983 / ∞</div></div>
              </div>
            </div>
          )}
          {active === "SLA policies" && (
            <div className="mt-6 rounded-xl border border-border bg-surface overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground"><tr><th className="text-left px-4 py-2.5">Priority</th><th className="text-left px-4 py-2.5">First response</th><th className="text-left px-4 py-2.5">Resolution</th></tr></thead>
                <tbody>
                  {[["Urgent", "15 min", "4 hours"], ["High", "1 hour", "8 hours"], ["Normal", "4 hours", "24 hours"], ["Low", "12 hours", "72 hours"]].map(([p, f, r]) => (
                    <tr key={p} className="border-t border-border"><td className="px-4 py-3 text-[13px]">{p}</td><td className="px-4 py-3 text-[13px]">{f}</td><td className="px-4 py-3 text-[13px]">{r}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {active !== "General" && active !== "Billing" && active !== "SLA policies" && (
            <div className="mt-8 rounded-xl border border-dashed border-border p-12 text-center text-sm text-muted-foreground">
              <div className="font-medium text-foreground mb-1">{active} settings</div>
              Fine-grained controls for {active.toLowerCase()} will appear here.
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
