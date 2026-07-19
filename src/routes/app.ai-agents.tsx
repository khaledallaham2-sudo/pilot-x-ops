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
import { Plus, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/app/ai-agents")({
  head: () => ({ meta: [{ title: "AI Agents — OpsPilot" }] }),
  component: Agents,
});

function Agents() {
  const { orgId } = useCurrentOrg();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", role: "Customer Support AI", tone: "Friendly, concise", language: "English", instructions: "" });

  const { data: agents, isLoading } = useQuery({
    queryKey: ["ai-agents", orgId], enabled: !!orgId,
    queryFn: async () => (await supabase.from("ai_agents").select("*").eq("organization_id", orgId!).order("created_at")).data ?? [],
  });

  async function create() {
    if (!orgId || !form.name.trim()) return;
    const { error } = await supabase.from("ai_agents").insert({ ...form, organization_id: orgId, status: "draft" });
    if (error) return toast.error(error.message);
    setOpen(false); setForm({ name: "", role: "Customer Support AI", tone: "Friendly, concise", language: "English", instructions: "" });
    qc.invalidateQueries({ queryKey: ["ai-agents"] });
  }
  async function toggleStatus(id: string, status: string) {
    await supabase.from("ai_agents").update({ status: status as "draft" | "active" | "paused" }).eq("id", id);
    qc.invalidateQueries({ queryKey: ["ai-agents"] });
  }

  return (
    <AppShell title="AI Agents" subtitle="Configure your AI assistants"
      actions={
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild><Button size="sm" className="gap-1"><Plus className="h-3.5 w-3.5" /> New agent</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>New AI agent</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div><Label>Name</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
              <div><Label>Role</Label><Input value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} /></div>
              <div className="grid grid-cols-2 gap-3">
                <div><Label>Tone</Label><Input value={form.tone} onChange={(e) => setForm({ ...form, tone: e.target.value })} /></div>
                <div><Label>Language</Label><Input value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })} /></div>
              </div>
              <div><Label>Instructions</Label><Textarea value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} /></div>
            </div>
            <DialogFooter><Button onClick={create} disabled={!form.name.trim()}>Create</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      }>
      <div className="p-6 max-w-[1200px] space-y-3">
        <p className="text-xs text-muted-foreground">AI runtime is not connected in this build — agents are persisted for configuration but do not yet handle conversations.</p>
        {isLoading && <div className="p-6 flex justify-center"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>}
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
          {(agents ?? []).map((a) => (
            <div key={a.id} className="rounded-xl border border-border bg-surface p-4">
              <div className="flex items-start gap-3">
                <div className="h-10 w-10 rounded-lg bg-gradient-to-br from-chart-4 to-primary flex items-center justify-center text-primary-foreground"><Sparkles className="h-5 w-5" /></div>
                <div className="flex-1">
                  <div className="text-sm font-medium">{a.name}</div>
                  <div className="text-xs text-muted-foreground">{a.role}</div>
                </div>
              </div>
              <div className="text-xs text-muted-foreground mt-3">Tone: {a.tone} · {a.language}</div>
              <div className="mt-3">
                <Select value={a.status} onValueChange={(v) => toggleStatus(a.id, v)}>
                  <SelectTrigger className="h-7 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>{["draft","active","paused"].map((s) => <SelectItem key={s} value={s} className="text-xs capitalize">{s}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
