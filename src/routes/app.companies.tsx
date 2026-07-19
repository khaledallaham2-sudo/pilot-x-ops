import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AppShell } from "@/components/app-shell";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentOrg } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Plus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { initialsOf } from "@/lib/format";

export const Route = createFileRoute("/app/companies")({
  head: () => ({ meta: [{ title: "Companies — OpsPilot" }] }),
  component: Companies,
});

function Companies() {
  const { orgId } = useCurrentOrg();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", domain: "", industry: "", size: "", website: "", notes: "" });

  const { data: companies, isLoading } = useQuery({
    queryKey: ["companies", orgId],
    enabled: !!orgId,
    queryFn: async () => {
      const { data } = await supabase.from("companies")
        .select("id, name, domain, industry, size, website, created_at")
        .eq("organization_id", orgId!)
        .order("created_at", { ascending: false });
      return data ?? [];
    },
  });

  async function create() {
    if (!orgId || !form.name.trim()) return;
    const { error } = await supabase.from("companies").insert({ ...form, organization_id: orgId });
    if (error) return toast.error(error.message);
    setOpen(false);
    setForm({ name: "", domain: "", industry: "", size: "", website: "", notes: "" });
    qc.invalidateQueries({ queryKey: ["companies"] });
    toast.success("Company created");
  }

  return (
    <AppShell title="Companies" subtitle={`${companies?.length ?? 0}`} actions={
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild><Button size="sm" className="gap-1"><Plus className="h-3.5 w-3.5" /> New company</Button></DialogTrigger>
        <DialogContent>
          <DialogHeader><DialogTitle>New company</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div><Label>Name</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Domain</Label><Input value={form.domain} onChange={(e) => setForm({ ...form, domain: e.target.value })} placeholder="acme.com" /></div>
              <div><Label>Website</Label><Input value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} /></div>
              <div><Label>Industry</Label><Input value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })} /></div>
              <div><Label>Size</Label><Input value={form.size} onChange={(e) => setForm({ ...form, size: e.target.value })} /></div>
            </div>
            <div><Label>Notes</Label><Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
          </div>
          <DialogFooter><Button onClick={create} disabled={!form.name.trim()}>Create</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    }>
      <div className="p-6 max-w-[1400px]">
        <div className="rounded-xl border border-border bg-surface overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium">Company</th>
                <th className="text-left px-4 py-2.5 font-medium">Domain</th>
                <th className="text-left px-4 py-2.5 font-medium">Industry</th>
                <th className="text-left px-4 py-2.5 font-medium">Size</th>
                <th className="text-left px-4 py-2.5 font-medium">Contacts</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && <tr><td colSpan={5} className="p-8 text-center"><Loader2 className="h-4 w-4 animate-spin inline text-muted-foreground" /></td></tr>}
              {!isLoading && (companies ?? []).length === 0 && <tr><td colSpan={5} className="p-12 text-center text-xs text-muted-foreground">No companies yet.</td></tr>}
              {(companies ?? []).map((c) => (
                <CompanyRow key={c.id} c={c} />
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}

function CompanyRow({ c }: { c: { id: string; name: string; domain: string | null; industry: string | null; size: string | null } }) {
  const { data: count } = useQuery({
    queryKey: ["company-contacts", c.id],
    queryFn: async () => (await supabase.from("customers").select("id", { count: "exact", head: true }).eq("company_id", c.id)).count ?? 0,
  });
  return (
    <tr className="border-t border-border hover:bg-accent/30">
      <td className="px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="h-7 w-7 rounded-md bg-gradient-to-br from-chart-4 to-primary text-[10px] font-semibold text-primary-foreground flex items-center justify-center">{initialsOf(c.name)}</div>
          <span className="text-[13px] font-medium">{c.name}</span>
        </div>
      </td>
      <td className="px-4 py-3 text-[13px] text-muted-foreground">{c.domain}</td>
      <td className="px-4 py-3 text-[13px]">{c.industry}</td>
      <td className="px-4 py-3 text-[13px]">{c.size}</td>
      <td className="px-4 py-3 text-[13px]">{count}</td>
    </tr>
  );
}
