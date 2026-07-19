import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AppShell } from "@/components/app-shell";
import { supabase } from "@/integrations/supabase/client";
import { useAuth, useCurrentOrg } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Plus, Loader2 } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/app/tasks")({
  head: () => ({ meta: [{ title: "Tasks — OpsPilot" }] }),
  component: Tasks,
});

function Tasks() {
  const { orgId } = useCurrentOrg();
  const { user } = useAuth();
  const qc = useQueryClient();
  const [title, setTitle] = useState("");

  const { data: tasks, isLoading } = useQuery({
    queryKey: ["tasks", orgId],
    enabled: !!orgId,
    queryFn: async () => (await supabase.from("tasks").select("*").eq("organization_id", orgId!).order("created_at", { ascending: false })).data ?? [],
  });

  async function add() {
    if (!orgId || !user || !title.trim()) return;
    const { error } = await supabase.from("tasks").insert({ organization_id: orgId, title: title.trim(), created_by: user.id });
    if (error) return toast.error(error.message);
    setTitle("");
    qc.invalidateQueries({ queryKey: ["tasks"] });
  }

  async function toggle(id: string, done: boolean) {
    await supabase.from("tasks").update({ status: done ? "done" : "todo" }).eq("id", id);
    qc.invalidateQueries({ queryKey: ["tasks"] });
  }

  return (
    <AppShell title="Tasks" subtitle={`${tasks?.length ?? 0}`}>
      <div className="p-6 max-w-3xl space-y-4">
        <div className="flex gap-2">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="New task…" onKeyDown={(e) => { if (e.key === "Enter") add(); }} />
          <Button onClick={add} disabled={!title.trim()} className="gap-1"><Plus className="h-3.5 w-3.5" /> Add</Button>
        </div>
        <div className="rounded-xl border border-border bg-surface divide-y divide-border">
          {isLoading && <div className="p-6 flex justify-center"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>}
          {!isLoading && (tasks ?? []).length === 0 && <div className="p-8 text-center text-xs text-muted-foreground">No tasks.</div>}
          {(tasks ?? []).map((t) => (
            <label key={t.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
              <Checkbox checked={t.status === "done"} onCheckedChange={(v) => toggle(t.id, !!v)} />
              <span className={t.status === "done" ? "line-through text-muted-foreground" : ""}>{t.title}</span>
            </label>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
