import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AppShell } from "@/components/app-shell";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentOrg } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Plus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { relativeTime } from "@/lib/format";

export const Route = createFileRoute("/app/knowledge")({
  head: () => ({ meta: [{ title: "Knowledge — OpsPilot" }] }),
  component: Knowledge,
});

function Knowledge() {
  const { orgId } = useCurrentOrg();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", kind: "website" as "website" | "upload" | "manual" | "api", location: "" });

  const { data: sources, isLoading } = useQuery({
    queryKey: ["knowledge_sources", orgId], enabled: !!orgId,
    queryFn: async () => (await supabase.from("knowledge_sources").select("*").eq("organization_id", orgId!).order("created_at", { ascending: false })).data ?? [],
  });

  async function create() {
    if (!orgId || !form.name.trim()) return;
    const { error } = await supabase.from("knowledge_sources").insert({ ...form, organization_id: orgId, status: "pending" });
    if (error) return toast.error(error.message);
    setOpen(false); setForm({ name: "", kind: "website", location: "" });
    qc.invalidateQueries({ queryKey: ["knowledge_sources"] });
  }

  return (
    <AppShell title="Knowledge" subtitle={`${sources?.length ?? 0} sources`}
      actions={
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild><Button size="sm" className="gap-1"><Plus className="h-3.5 w-3.5" /> Add source</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>Add knowledge source</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div><Label>Name</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
              <div>
                <Label>Type</Label>
                <Select value={form.kind} onValueChange={(v) => setForm({ ...form, kind: v as typeof form.kind })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="website">Website</SelectItem>
                    <SelectItem value="upload">Upload</SelectItem>
                    <SelectItem value="manual">Manual</SelectItem>
                    <SelectItem value="api">API</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div><Label>URL / location</Label><Input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="https://help.example.com" /></div>
            </div>
            <DialogFooter><Button onClick={create} disabled={!form.name.trim()}>Add</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      }>
      <div className="p-6 max-w-[1200px] space-y-3">
        <p className="text-xs text-muted-foreground">Crawling and article ingestion are not implemented in this build. Sources are persisted for configuration.</p>
        {isLoading && <div className="p-6 flex justify-center"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>}
        <div className="rounded-xl border border-border bg-surface overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium">Source</th>
                <th className="text-left px-4 py-2.5 font-medium">Type</th>
                <th className="text-left px-4 py-2.5 font-medium">Status</th>
                <th className="text-left px-4 py-2.5 font-medium">Articles</th>
                <th className="text-left px-4 py-2.5 font-medium">Added</th>
              </tr>
            </thead>
            <tbody>
              {(sources ?? []).map((s) => (
                <tr key={s.id} className="border-t border-border">
                  <td className="px-4 py-3">
                    <div className="text-[13px] font-medium">{s.name}</div>
                    <div className="text-[11px] text-muted-foreground">{s.location}</div>
                  </td>
                  <td className="px-4 py-3 text-[12px] capitalize">{s.kind}</td>
                  <td className="px-4 py-3"><span className="text-[11px] px-2 py-0.5 rounded bg-muted text-muted-foreground capitalize">{s.status}</span></td>
                  <td className="px-4 py-3 text-[13px]">{s.article_count ?? 0}</td>
                  <td className="px-4 py-3 text-[12px] text-muted-foreground">{relativeTime(s.created_at)}</td>
                </tr>
              ))}
              {!isLoading && (sources ?? []).length === 0 && <tr><td colSpan={5} className="p-12 text-center text-xs text-muted-foreground">No knowledge sources yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
