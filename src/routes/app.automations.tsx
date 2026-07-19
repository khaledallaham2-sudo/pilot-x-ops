import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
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
import { Plus, Loader2, Zap, Play, Pause, Trash2, TestTube2, ChevronRight, Copy } from "lucide-react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import {
  TRIGGER_TYPES, CONDITION_FIELDS, OPERATORS_FOR_TYPE, ACTION_TYPES,
} from "@/lib/automations/registry";
import { saveAutomation, dryRunAutomation } from "@/lib/automations/automations.functions";

export const Route = createFileRoute("/app/automations")({
  head: () => ({ meta: [{ title: "Automations — OpsPilot" }] }),
  component: Automations,
});

type Rule = { field: string; operator: string; value?: unknown };
type Conditions = { match: "all" | "any"; rules: Rule[] };
type Action = { type: string; name?: string; config?: Record<string, any> };

function Automations() {
  const { orgId } = useCurrentOrg();
  const qc = useQueryClient();
  const [openCreate, setOpenCreate] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);

  const { data: rows, isLoading } = useQuery({
    queryKey: ["automations", orgId], enabled: !!orgId,
    queryFn: async () => (await supabase.from("automations").select("*").eq("organization_id", orgId!).order("created_at", { ascending: false })).data ?? [],
  });

  async function createAutomation(name: string) {
    if (!orgId || !name.trim()) return;
    const { data, error } = await supabase.from("automations").insert({
      organization_id: orgId, name, status: "draft" as any,
      trigger_type: "conversation.created" as any,
      conditions: { match: "all", rules: [] } as any,
      actions: [] as any,
    }).select("id").maybeSingle();
    if (error) return toast.error(error.message);
    setOpenCreate(false);
    qc.invalidateQueries({ queryKey: ["automations"] });
    if (data) setSelected(data.id);
  }
  async function setStatus(id: string, s: string) {
    const { error } = await supabase.from("automations").update({ status: s as any }).eq("id", id);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["automations"] });
  }
  async function duplicate(id: string) {
    const src = (rows ?? []).find((r) => r.id === id);
    if (!src || !orgId) return;
    await supabase.from("automations").insert({
      organization_id: orgId, name: `${src.name} (copy)`, description: src.description,
      status: "draft" as any, trigger_type: (src as any).trigger_type ?? "conversation.created",
      conditions: (src as any).conditions ?? { match: "all", rules: [] },
      actions: (src as any).actions ?? [],
    } as any);
    qc.invalidateQueries({ queryKey: ["automations"] });
  }
  async function archive(id: string) {
    await supabase.from("automations").update({ status: "archived" as any }).eq("id", id);
    qc.invalidateQueries({ queryKey: ["automations"] });
  }

  const active = (rows ?? []).find((r) => r.id === selected);

  return (
    <AppShell title="Automations" subtitle="Rules that run on internal events"
      actions={
        <Dialog open={openCreate} onOpenChange={setOpenCreate}>
          <DialogTrigger asChild><Button size="sm" className="gap-1"><Plus className="h-3.5 w-3.5" /> New automation</Button></DialogTrigger>
          <CreateDialog onCreate={createAutomation} />
        </Dialog>
      }>
      <div className="flex gap-4 p-4 h-[calc(100vh-120px)]">
        <aside className="w-80 flex-shrink-0 rounded-xl border border-border bg-surface overflow-auto">
          {isLoading && <div className="p-6 flex justify-center"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>}
          {(rows ?? []).map((r) => (
            <button key={r.id} onClick={() => setSelected(r.id)}
              className={`w-full text-left p-3 border-b border-border hover:bg-accent/30 transition ${selected === r.id ? "bg-accent/40" : ""}`}>
              <div className="flex items-center gap-2">
                <div className="h-7 w-7 rounded-md bg-warning/15 text-warning flex items-center justify-center"><Zap className="h-3.5 w-3.5" /></div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium truncate">{r.name}</div>
                  <div className="text-[11px] text-muted-foreground truncate">{(r as any).trigger_type ?? "—"} · {r.status}</div>
                </div>
                <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
              </div>
            </button>
          ))}
          {!isLoading && (rows ?? []).length === 0 && <div className="p-8 text-center text-xs text-muted-foreground">No automations yet.</div>}
        </aside>
        <section className="flex-1 rounded-xl border border-border bg-surface overflow-auto">
          {active ? (
            <Builder key={active.id} row={active as any} onStatus={setStatus} onDuplicate={duplicate} onArchive={archive} />
          ) : (
            <div className="h-full flex items-center justify-center text-xs text-muted-foreground">Select an automation to edit</div>
          )}
        </section>
      </div>
    </AppShell>
  );
}

function CreateDialog({ onCreate }: { onCreate: (n: string) => void }) {
  const [name, setName] = useState("");
  return (
    <DialogContent>
      <DialogHeader><DialogTitle>New automation</DialogTitle></DialogHeader>
      <div className="space-y-3">
        <div><Label>Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
      </div>
      <DialogFooter><Button onClick={() => onCreate(name)} disabled={!name.trim()}>Create draft</Button></DialogFooter>
    </DialogContent>
  );
}

function Builder({ row, onStatus, onDuplicate, onArchive }: {
  row: any; onStatus: (id: string, s: string) => void;
  onDuplicate: (id: string) => void; onArchive: (id: string) => void;
}) {
  const qc = useQueryClient();
  const save = useServerFn(saveAutomation);
  const dry = useServerFn(dryRunAutomation);

  const [name, setName] = useState(row.name);
  const [description, setDescription] = useState(row.description ?? "");
  const [triggerType, setTriggerType] = useState<string>(row.trigger_type ?? "conversation.created");
  const [conditions, setConditions] = useState<Conditions>(
    row.conditions && typeof row.conditions === "object" ? row.conditions : { match: "all", rules: [] },
  );
  const [actions, setActions] = useState<Action[]>(Array.isArray(row.actions) ? row.actions : []);
  const [saving, setSaving] = useState(false);
  const [dryResult, setDryResult] = useState<any>(null);

  const { data: runs } = useQuery({
    queryKey: ["automation-runs", row.id],
    queryFn: async () => (await supabase.from("automation_runs").select("*").eq("automation_id", row.id).order("created_at", { ascending: false }).limit(20)).data ?? [],
  });

  async function persist(activate: boolean) {
    setSaving(true);
    try {
      await save({ data: { id: row.id, name, description, trigger_type: triggerType, trigger_config: {}, conditions, actions, activate } });
      toast.success(activate ? "Activated" : "Saved draft");
      qc.invalidateQueries({ queryKey: ["automations"] });
    } catch (e: any) {
      toast.error(e?.message ?? "Save failed");
    } finally { setSaving(false); }
  }

  async function runDry() {
    try {
      const r = await dry({ data: {
        automation_id: row.id,
        sample_event: { event_type: triggerType, entity_type: triggerType.split(".")[0], entity_id: null, payload: {} },
      }});
      setDryResult(r);
    } catch (e: any) { toast.error(e?.message ?? "Dry run failed"); }
  }

  return (
    <div className="p-6 max-w-3xl mx-auto space-y-6">
      <header className="flex items-center gap-2">
        <Input value={name} onChange={(e) => setName(e.target.value)} className="text-base font-medium" />
        <Select value={row.status} onValueChange={(v) => onStatus(row.id, v)}>
          <SelectTrigger className="h-8 w-32 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>{["draft","active","paused","archived"].map((s) => <SelectItem key={s} value={s} className="text-xs capitalize">{s}</SelectItem>)}</SelectContent>
        </Select>
        <Button size="sm" variant="outline" onClick={() => onDuplicate(row.id)} className="gap-1"><Copy className="h-3.5 w-3.5" /></Button>
        <Button size="sm" variant="outline" onClick={() => onArchive(row.id)} className="gap-1"><Trash2 className="h-3.5 w-3.5" /></Button>
      </header>

      <Textarea placeholder="Description" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />

      <section className="space-y-2">
        <div className="text-[11px] uppercase tracking-wider text-muted-foreground">When</div>
        <Select value={triggerType} onValueChange={setTriggerType}>
          <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
          <SelectContent>{TRIGGER_TYPES.map((t) => <SelectItem key={t} value={t} className="text-xs">{t}</SelectItem>)}</SelectContent>
        </Select>
      </section>

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <div className="text-[11px] uppercase tracking-wider text-muted-foreground">If</div>
          <Select value={conditions.match} onValueChange={(v) => setConditions({ ...conditions, match: v as any })}>
            <SelectTrigger className="h-7 w-28 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="all" className="text-xs">Match ALL</SelectItem><SelectItem value="any" className="text-xs">Match ANY</SelectItem></SelectContent>
          </Select>
        </div>
        {conditions.rules.map((r, i) => (
          <RuleRow key={i} rule={r} onChange={(nr) => {
            const copy = conditions.rules.slice(); copy[i] = nr; setConditions({ ...conditions, rules: copy });
          }} onRemove={() => setConditions({ ...conditions, rules: conditions.rules.filter((_, j) => j !== i) })} />
        ))}
        <Button size="sm" variant="ghost" onClick={() => setConditions({ ...conditions, rules: [...conditions.rules, { field: "conversation.channel", operator: "equals", value: "" }] })}>+ Add condition</Button>
      </section>

      <section className="space-y-2">
        <div className="text-[11px] uppercase tracking-wider text-muted-foreground">Then</div>
        {actions.map((a, i) => (
          <ActionRow key={i} action={a} onChange={(na) => { const copy = actions.slice(); copy[i] = na; setActions(copy); }}
            onRemove={() => setActions(actions.filter((_, j) => j !== i))} />
        ))}
        <Button size="sm" variant="ghost" onClick={() => setActions([...actions, { type: "set_priority", config: { priority: "high" } }])}>+ Add action</Button>
      </section>

      <footer className="flex items-center gap-2 pt-4 border-t border-border">
        <Button size="sm" onClick={() => persist(false)} disabled={saving}>Save draft</Button>
        <Button size="sm" onClick={() => persist(true)} disabled={saving} className="gap-1"><Play className="h-3.5 w-3.5" /> Activate</Button>
        {row.status === "active" && <Button size="sm" variant="outline" onClick={() => onStatus(row.id, "paused")} className="gap-1"><Pause className="h-3.5 w-3.5" /> Pause</Button>}
        <Button size="sm" variant="outline" onClick={runDry} className="gap-1 ml-auto"><TestTube2 className="h-3.5 w-3.5" /> Dry run</Button>
      </footer>

      {dryResult && (
        <div className="rounded-lg border border-border bg-background p-3 text-xs space-y-1">
          <div className="font-medium">Dry run: {dryResult.status}</div>
          {dryResult.skipped_reason && <div className="text-muted-foreground">Skipped: {dryResult.skipped_reason}</div>}
          {dryResult.steps?.map((s: any, i: number) => (
            <div key={i} className="flex gap-2"><span className="text-muted-foreground w-8">{i + 1}.</span><span>{s.type}</span><span className="text-muted-foreground">→ {s.status}</span>{s.error && <span className="text-destructive">{s.error}</span>}</div>
          ))}
        </div>
      )}

      <section className="pt-6 border-t border-border">
        <div className="text-[11px] uppercase tracking-wider text-muted-foreground mb-2">Recent runs</div>
        <div className="space-y-1">
          {(runs ?? []).map((r: any) => (
            <div key={r.id} className="flex items-center gap-3 text-xs p-2 rounded border border-border">
              <span className="font-mono text-muted-foreground">{new Date(r.created_at).toLocaleString()}</span>
              <span className="capitalize">{r.status}</span>
              {r.skipped_reason && <span className="text-muted-foreground">({r.skipped_reason})</span>}
              {r.error_summary && <span className="text-destructive truncate">{r.error_summary}</span>}
            </div>
          ))}
          {(runs ?? []).length === 0 && <div className="text-xs text-muted-foreground">No runs yet.</div>}
        </div>
      </section>
    </div>
  );
}

function RuleRow({ rule, onChange, onRemove }: { rule: Rule; onChange: (r: Rule) => void; onRemove: () => void }) {
  const type = (CONDITION_FIELDS as any)[rule.field] ?? "string";
  const ops = OPERATORS_FOR_TYPE[type] ?? [];
  const showValue = !["exists","not_exists"].includes(rule.operator);
  return (
    <div className="flex gap-2 items-center">
      <Select value={rule.field} onValueChange={(v) => onChange({ ...rule, field: v })}>
        <SelectTrigger className="h-8 text-xs flex-1"><SelectValue /></SelectTrigger>
        <SelectContent>{Object.keys(CONDITION_FIELDS).map((f) => <SelectItem key={f} value={f} className="text-xs">{f}</SelectItem>)}</SelectContent>
      </Select>
      <Select value={rule.operator} onValueChange={(v) => onChange({ ...rule, operator: v })}>
        <SelectTrigger className="h-8 text-xs w-36"><SelectValue /></SelectTrigger>
        <SelectContent>{ops.map((o) => <SelectItem key={o} value={o} className="text-xs">{o}</SelectItem>)}</SelectContent>
      </Select>
      {showValue && <Input className="h-8 text-xs flex-1" value={(rule.value as any) ?? ""} onChange={(e) => onChange({ ...rule, value: e.target.value })} />}
      <Button size="sm" variant="ghost" onClick={onRemove} className="h-8 w-8 p-0"><Trash2 className="h-3.5 w-3.5" /></Button>
    </div>
  );
}

function ActionRow({ action, onChange, onRemove }: { action: Action; onChange: (a: Action) => void; onRemove: () => void }) {
  const configKeys = useMemo(() => {
    switch (action.type) {
      case "assign_user": return ["user_id"];
      case "assign_team": return ["team_id"];
      case "set_priority": return ["priority"];
      case "set_status": return ["status"];
      case "set_ai_mode": return ["ai_mode"];
      case "add_tag":
      case "remove_tag": return ["tag_id", "entity_type"];
      case "create_ticket": return ["title", "priority"];
      case "create_task": return ["title", "description", "assigned_user_id"];
      case "create_notification": return ["user_id", "title", "body"];
      case "add_internal_note": return ["body"];
      case "send_webhook":
      case "run_n8n_workflow": return ["webhook_endpoint_id"];
      default: return [];
    }
  }, [action.type]);
  return (
    <div className="rounded-lg border border-border bg-background p-3 space-y-2">
      <div className="flex gap-2">
        <Select value={action.type} onValueChange={(v) => onChange({ ...action, type: v, config: {} })}>
          <SelectTrigger className="h-8 text-xs flex-1"><SelectValue /></SelectTrigger>
          <SelectContent>{ACTION_TYPES.map((t) => <SelectItem key={t} value={t} className="text-xs">{t}</SelectItem>)}</SelectContent>
        </Select>
        <Button size="sm" variant="ghost" onClick={onRemove} className="h-8 w-8 p-0"><Trash2 className="h-3.5 w-3.5" /></Button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {configKeys.map((k) => (
          <div key={k}>
            <Label className="text-[11px] text-muted-foreground">{k}</Label>
            <Input className="h-8 text-xs" value={(action.config as any)?.[k] ?? ""} onChange={(e) => onChange({ ...action, config: { ...(action.config ?? {}), [k]: e.target.value } })} />
          </div>
        ))}
      </div>
    </div>
  );
}
