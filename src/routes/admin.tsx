import { createFileRoute, Link } from "@tanstack/react-router";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Shield, Building2, Users, CreditCard, Activity, AlertTriangle } from "lucide-react";

export const Route = createFileRoute("/admin")({
  head: () => ({ meta: [{ title: "Super Admin — OpsPilot" }] }),
  component: Admin,
});

// Illustrative preview data. Replace with a query against `organizations` once
// the super-admin role is provisioned.
const ORGS = [
  { name: "Example Retail Co.", plan: "Business", seats: 7, mrr: "$799", convos: 12842, status: "Active" },
  { name: "Northwind Labs", plan: "Trial", seats: 3, mrr: "$0", convos: 218, status: "Trial" },
  { name: "Contoso Craft", plan: "Professional", seats: 5, mrr: "$299", convos: 1284, status: "Active" },
  { name: "Fabrikam Home", plan: "Business", seats: 12, mrr: "$799", convos: 8291, status: "Active" },
  { name: "Globex Outdoor", plan: "Enterprise", seats: 42, mrr: "$4,200", convos: 42918, status: "Active" },
  { name: "Initech Retail", plan: "Business", seats: 8, mrr: "$0", convos: 128, status: "Churned" },
];

function Admin() {
  return (
    <div className="min-h-screen bg-background">
      <header className="h-14 border-b border-border flex items-center px-6 gap-4">
        <Logo />
        <div className="text-xs px-2 py-0.5 rounded bg-destructive/15 text-destructive flex items-center gap-1"><Shield className="h-3 w-3" /> Super Admin</div>
        <Link to="/app" className="ml-auto"><Button variant="outline" size="sm">Exit admin</Button></Link>
      </header>
      <div className="p-6 max-w-[1600px] space-y-6">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight">Platform overview</h1>
          <p className="text-sm text-muted-foreground mt-1">System-wide health, tenants, and usage.</p>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
          {[
            { l: "Organizations", v: "128", i: Building2 },
            { l: "Users", v: "1,842", i: Users },
            { l: "MRR", v: "$284k", i: CreditCard },
            { l: "Active subs", v: "112", i: Activity },
            { l: "AI convos / day", v: "48.2k", i: Activity },
            { l: "Errors (24h)", v: "3", i: AlertTriangle },
          ].map((k) => (
            <div key={k.l} className="rounded-xl border border-border bg-surface p-4">
              <div className="flex items-center justify-between"><div className="text-[11px] uppercase tracking-wider text-muted-foreground">{k.l}</div><k.i className="h-3.5 w-3.5 text-muted-foreground" /></div>
              <div className="mt-2 font-display text-2xl font-semibold">{k.v}</div>
            </div>
          ))}
        </div>
        <div className="rounded-xl border border-border bg-surface overflow-hidden">
          <div className="p-4 border-b border-border text-sm font-medium">Organizations</div>
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr><th className="text-left px-4 py-2.5">Org</th><th className="text-left px-4 py-2.5">Plan</th><th className="text-left px-4 py-2.5">Seats</th><th className="text-left px-4 py-2.5">MRR</th><th className="text-left px-4 py-2.5">Conversations</th><th className="text-left px-4 py-2.5">Status</th></tr>
            </thead>
            <tbody>
              {ORGS.map((o) => (
                <tr key={o.name} className="border-t border-border hover:bg-accent/30 cursor-pointer">
                  <td className="px-4 py-3 text-[13px]">{o.name}</td>
                  <td className="px-4 py-3 text-[13px]">{o.plan}</td>
                  <td className="px-4 py-3 text-[13px]">{o.seats}</td>
                  <td className="px-4 py-3 text-[13px]">{o.mrr}</td>
                  <td className="px-4 py-3 text-[13px]">{o.convos.toLocaleString()}</td>
                  <td className="px-4 py-3"><span className={`text-[11px] px-2 py-0.5 rounded ${o.status === "Active" ? "bg-success/15 text-success" : o.status === "Trial" ? "bg-warning/15 text-warning" : "bg-muted text-muted-foreground"}`}>{o.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
