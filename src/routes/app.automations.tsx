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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Plus, Loader2, Zap } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/app/automations")({
  head: () => ({ meta: [{ title: "Automations — OpsPilot" }] }),
  component: Automations,
});

function Automations() {
  const { orgId } = useCurrentOrg();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", description: "" });

  const { data: rows, isLoading } = useQuery({
    queryKey: ["automations", orgId], enabled: !!orgId,
    queryFn: async () => (await supabase.from("automations").select("*").eq("organization_id", orgId!).order("created_at", { ascending: false })).data ?? [],
  });

  async function create() {
    if (!orgId || !form.name.trim()) return;
    const { error } = await supabase.from("automations").insert({ ...form, organization_id: orgId, status: "draft" });
    if (error) return toast.error(error.message);
    setOpen(false); setForm({ name: "", description: "" });
    qc.invalidateQueries({ queryKey: ["automations"] });
  }
  async function setStatus(id: string, s: string) {
    await supabase.from("automations").update({ status: s as "draft" | "active" | "paused" }).eq("id", id);
    qc.invalidateQueries({ queryKey: ["automations"] });
  }

  return (
    <AppShell title="Automations" subtitle="Rules that run on conversation events"
      actions={
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild><Button size="sm" className="gap-1"><Plus className="h-3.5 w-3.5" /> New automation</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>New automation</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div><Label>Name</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
              <div><Label>Description</Label><Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
            </div>
            <DialogFooter><Button onClick={create} disabled={!form.name.trim()}>Create</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      }>
      <div className="p-6 max-w-[1200px] space-y-3">
        <p className="text-xs text-muted-foreground">Automations are persisted for configuration; the execution engine is not wired in this build.</p>
        {isLoading && <div className="p-6 flex justify-center"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>}
        <div className="grid md:grid-cols-2 gap-3">
          {(rows ?? []).map((r) => (
            <div key={r.id} className="rounded-xl border border-border bg-surface p-4">
              <div className="flex items-start gap-3">
                <div className="h-9 w-9 rounded-lg bg-warning/15 text-warning flex items-center justify-center"><Zap className="h-4 w-4" /></div>
                <div className="flex-1">
                  <div className="text-sm font-medium">{r.name}</div>
                  <div className="text-xs text-muted-foreground">{r.description}</div>
                </div>
              </div>
              <div className="mt-3">
                <Select value={r.status} onValueChange={(v) => setStatus(r.id, v)}>
                  <SelectTrigger className="h-7 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>{["draft","active","paused"].map((s) => <SelectItem key={s} value={s} className="text-xs capitalize">{s}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
          ))}
          {!isLoading && (rows ?? []).length === 0 && <div className="col-span-2 p-12 text-center text-xs text-muted-foreground">No automations yet.</div>}
        </div>
      </div>
    </AppShell>
  );
}
