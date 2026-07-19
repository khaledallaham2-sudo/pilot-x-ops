import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CUSTOMERS } from "@/lib/mock-data";
import { Plus, Search, Filter, Download } from "lucide-react";

export const Route = createFileRoute("/app/customers")({
  head: () => ({ meta: [{ title: "Customers — OpsPilot" }] }),
  component: Customers,
});

const STATUS: Record<string, string> = {
  VIP: "bg-primary/15 text-primary",
  Active: "bg-success/15 text-success",
  Trial: "bg-warning/15 text-warning",
  Churned: "bg-muted text-muted-foreground",
};

function Customers() {
  return (
    <AppShell title="Customers" subtitle="8,412 customers"
      actions={<><Button variant="outline" size="sm" className="gap-1.5"><Download className="h-3.5 w-3.5" /> Export</Button><Button size="sm" className="gap-1"><Plus className="h-3.5 w-3.5" /> New customer</Button></>}>
      <div className="p-6 max-w-[1600px] space-y-4">
        <div className="flex items-center gap-2 border-b border-border pb-3">
          {["All customers", "VIP", "Active", "Trials", "Churned", "Recently contacted"].map((v, i) => (
            <button key={v} className={`text-[13px] px-2.5 py-1 rounded-md ${i === 0 ? "bg-accent" : "text-muted-foreground hover:bg-accent/60"}`}>{v}</button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input placeholder="Search customers, companies, emails…" className="pl-8 h-9" />
          </div>
          <Button variant="outline" size="sm" className="gap-1.5"><Filter className="h-3.5 w-3.5" /> Filter</Button>
        </div>
        <div className="rounded-xl border border-border bg-surface overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium">Customer</th>
                <th className="text-left px-4 py-2.5 font-medium">Company</th>
                <th className="text-left px-4 py-2.5 font-medium">Status</th>
                <th className="text-left px-4 py-2.5 font-medium">Tags</th>
                <th className="text-left px-4 py-2.5 font-medium">Convos</th>
                <th className="text-left px-4 py-2.5 font-medium">Tickets</th>
                <th className="text-left px-4 py-2.5 font-medium">CSAT</th>
                <th className="text-left px-4 py-2.5 font-medium">Owner</th>
                <th className="text-left px-4 py-2.5 font-medium">Last contact</th>
              </tr>
            </thead>
            <tbody>
              {CUSTOMERS.map((c) => (
                <tr key={c.id} className="border-t border-border hover:bg-accent/30 cursor-pointer">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <div className="h-7 w-7 rounded-full bg-gradient-to-br from-chart-4 to-primary text-[10px] flex items-center justify-center text-primary-foreground font-semibold">{c.initials}</div>
                      <div>
                        <div className="text-[13px]">{c.name}</div>
                        <div className="text-[11px] text-muted-foreground">{c.email}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-[13px]">{c.company}</td>
                  <td className="px-4 py-3"><span className={`text-[11px] px-2 py-0.5 rounded ${STATUS[c.status]}`}>{c.status}</span></td>
                  <td className="px-4 py-3"><div className="flex gap-1">{c.tags.map((t) => <span key={t} className="text-[10px] px-1.5 py-0.5 rounded bg-accent text-muted-foreground">{t}</span>)}</div></td>
                  <td className="px-4 py-3 text-[13px]">{c.conversations}</td>
                  <td className="px-4 py-3 text-[13px]">{c.tickets}</td>
                  <td className="px-4 py-3 text-[13px]">{c.csat.toFixed(1)}</td>
                  <td className="px-4 py-3 text-[13px] text-muted-foreground">{c.owner}</td>
                  <td className="px-4 py-3 text-[12px] text-muted-foreground">{c.lastContact}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
