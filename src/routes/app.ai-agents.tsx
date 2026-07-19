import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AppShell } from "@/components/app-shell";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentOrg } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Plus, Loader2, Sparkles, Play, Pause, CheckCircle2, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { setAgentStatus } from "@/lib/ai/ai.functions";

export const Route = createFileRoute("/app/ai-agents")({
  head: () => ({ meta: [{ title: "AI Agents — OpsPilot" }] }),
  component: Agents,
});

const MODES: Array<{ v: "human_only" | "copilot" | "ai_first" | "fully_automated"; label: string; desc: string }> = [
  { v: "human_only", label: "Human only", desc: "Agents write every reply themselves." },
  { v: "copilot", label: "Copilot", desc: "AI drafts suggestions; humans send." },
  { v: "ai_first", label: "AI-first", desc: "AI responds first, escalates when unsure." },
  { v: "fully_automated", label: "Fully automated", desc: "AI handles end-to-end with monitoring." },
];

const MODELS = [
  "google/gemini-3.5-flash",
  "google/gemini-3.1-flash-lite",
  "google/gemini-3.1-pro-preview",
];

function Agents() {
  const { orgId } = useCurrentOrg();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const setStatus = useServerFn(setAgentStatus);
  const [form, setForm] = useState({
    name: "", role: "Customer Support AI", tone: "Friendly, concise",
    language: "English", instructions: "", model: "google/gemini-3.5-flash",
    conversation_mode: "copilot" as (typeof MODES)[number]["v"],
    confidence_threshold: 0.7, auto_send_enabled: false,
  });

  const { data: agents, isLoading, refetch } = useQuery({
    queryKey: ["ai-agents", orgId], enabled: !!orgId,
    queryFn: async () => (await supabase.from("ai_agents").select("*").eq("organization_id", orgId!).order("created_at")).data ?? [],
  });

  async function create() {
    if (!orgId || !form.name.trim()) return;
    const { error } = await supabase.from("ai_agents").insert({ ...form, organization_id: orgId, status: "draft" });
    if (error) return toast.error(error.message);
    setOpen(false);
    setForm({ name: "", role: "Customer Support AI", tone: "Friendly, concise", language: "English", instructions: "", model: "google/gemini-3.5-flash", conversation_mode: "copilot", confidence_threshold: 0.7, auto_send_enabled: false });
    qc.invalidateQueries({ queryKey: ["ai-agents"] });
  }

  async function updateAgent(id: string, patch: Record<string, unknown>) {
    const { error } = await supabase.from("ai_agents").update(patch as never).eq("id", id);
    if (error) return toast.error(error.message);
    refetch();
  }

  async function activate(agent: { id: string; status: string; instructions: string | null }) {
    if (!agent.instructions || agent.instructions.length < 20) {
      return toast.error("Add instructions before activating (min 20 chars).");
    }
    try {
      await setStatus({ data: { agentId: agent.id, status: agent.status === "active" ? "paused" : "active" } });
      toast.success(agent.status === "active" ? "Agent paused" : "Agent activated");
      refetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  }

  return (
    <AppShell title="AI Agents" subtitle="Configure and activate your AI teammates"
      actions={
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild><Button size="sm" className="gap-1"><Plus className="h-3.5 w-3.5" /> New agent</Button></DialogTrigger>
          <DialogContent className="max-w-lg">
            <DialogHeader><DialogTitle>New AI agent</DialogTitle></DialogHeader>
            <div className="space-y-3 max-h-[70vh] overflow-y-auto">
              <div><Label>Name</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Alex" /></div>
              <div><Label>Role</Label><Input value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} /></div>
              <div className="grid grid-cols-2 gap-3">
                <div><Label>Tone</Label><Input value={form.tone} onChange={(e) => setForm({ ...form, tone: e.target.value })} /></div>
                <div><Label>Language</Label><Input value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })} /></div>
              </div>
              <div>
                <Label>Model</Label>
                <Select value={form.model} onValueChange={(v) => setForm({ ...form, model: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{MODELS.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <Label>Instructions</Label>
                <Textarea value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} className="min-h-[120px]"
                  placeholder="You are a customer support agent for … Always cite the knowledge source. Never invent policies." />
              </div>
            </div>
            <DialogFooter><Button onClick={create} disabled={!form.name.trim()}>Create</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      }>
      <div className="p-6 max-w-[1400px] space-y-4">
        {isLoading && <div className="p-6 flex justify-center"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>}
        <div className="grid gap-4">
          {(agents ?? []).map((a) => {
            const ready = (a.instructions?.length ?? 0) >= 20;
            return (
              <div key={a.id} className="rounded-xl border border-border bg-surface p-5">
                <div className="flex items-start gap-4">
                  <div className="h-12 w-12 rounded-lg bg-gradient-to-br from-chart-4 to-primary flex items-center justify-center text-primary-foreground shrink-0"><Sparkles className="h-5 w-5" /></div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <div className="text-sm font-medium">{a.name}</div>
                      <span className={`text-[10px] px-1.5 py-0.5 rounded capitalize ${a.status === "active" ? "bg-success/15 text-success" : a.status === "paused" ? "bg-warning/15 text-warning" : "bg-muted text-muted-foreground"}`}>{a.status}</span>
                    </div>
                    <div className="text-xs text-muted-foreground">{a.role} · {a.model ?? "gemini-3.5-flash"} · {a.language}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Link to="/app/playground" search={{ agent: a.id } as never}>
                      <Button size="sm" variant="outline" className="gap-1"><Play className="h-3 w-3" /> Test</Button>
                    </Link>
                    <Button size="sm" variant={a.status === "active" ? "outline" : "default"} onClick={() => activate(a)} disabled={!ready} className="gap-1">
                      {a.status === "active" ? <><Pause className="h-3 w-3" /> Pause</> : <><Play className="h-3 w-3" /> Activate</>}
                    </Button>
                  </div>
                </div>

                <div className="grid md:grid-cols-2 gap-4 mt-4">
                  <div>
                    <Label className="text-[11px] uppercase tracking-wider text-muted-foreground">Conversation mode</Label>
                    <Select value={a.conversation_mode ?? "copilot"} onValueChange={(v) => updateAgent(a.id, { conversation_mode: v })}>
                      <SelectTrigger className="h-8 mt-1"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {MODES.map((m) => <SelectItem key={m.v} value={m.v}><div><div className="text-xs font-medium">{m.label}</div><div className="text-[10px] text-muted-foreground">{m.desc}</div></div></SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-[11px] uppercase tracking-wider text-muted-foreground">Confidence threshold ({((a.confidence_threshold ?? 0.7) * 100).toFixed(0)}%)</Label>
                    <input type="range" min={0.3} max={0.95} step={0.05} value={a.confidence_threshold ?? 0.7}
                      onChange={(e) => updateAgent(a.id, { confidence_threshold: Number(e.target.value) })}
                      className="w-full mt-2 accent-primary" />
                    <div className="text-[11px] text-muted-foreground">Escalate to human if the AI's confidence drops below this.</div>
                  </div>
                  <div>
                    <Label className="text-[11px] uppercase tracking-wider text-muted-foreground">Instructions</Label>
                    <Textarea value={a.instructions ?? ""} onChange={(e) => updateAgent(a.id, { instructions: e.target.value })}
                      className="min-h-[80px] mt-1 text-xs" />
                  </div>
                  <div className="space-y-3">
                    <div>
                      <Label className="text-[11px] uppercase tracking-wider text-muted-foreground">Model</Label>
                      <Select value={a.model ?? "google/gemini-3.5-flash"} onValueChange={(v) => updateAgent(a.id, { model: v })}>
                        <SelectTrigger className="h-8 mt-1"><SelectValue /></SelectTrigger>
                        <SelectContent>{MODELS.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                    <div className="flex items-center justify-between rounded-lg border border-border p-3">
                      <div>
                        <div className="text-xs font-medium">Auto-send in AI-first mode</div>
                        <div className="text-[11px] text-muted-foreground">When off, AI replies land as drafts.</div>
                      </div>
                      <Switch checked={a.auto_send_enabled ?? false} onCheckedChange={(v) => updateAgent(a.id, { auto_send_enabled: v })} />
                    </div>
                  </div>
                </div>

                <div className={`mt-4 flex items-center gap-2 text-xs ${ready ? "text-success" : "text-warning"}`}>
                  {ready ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertCircle className="h-3.5 w-3.5" />}
                  {ready ? "Ready to activate" : "Add instructions (min 20 chars) before activating"}
                </div>
              </div>
            );
          })}
          {!isLoading && (agents ?? []).length === 0 && (
            <div className="rounded-xl border border-dashed border-border p-12 text-center">
              <Sparkles className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
              <div className="text-sm">No agents yet. Create your first AI teammate.</div>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
