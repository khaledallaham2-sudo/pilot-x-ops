import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AppShell } from "@/components/app-shell";
import { supabase } from "@/integrations/supabase/client";
import { useAuth, useCurrentOrg } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Plus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { relativeTime } from "@/lib/format";

const STATUS = ["open","in_progress","waiting_customer","waiting_internal","resolved","closed"] as const;
const PRIO = ["low","normal","high","urgent"] as const;
const STATUS_COLOR: Record<string, string> = { open: "bg-info/15 text-info", in_progress: "bg-primary/15 text-primary", waiting_customer: "bg-warning/15 text-warning", waiting_internal: "bg-warning/15 text-warning", resolved: "bg-success/15 text-success", closed: "bg-muted text-muted-foreground" };
const PRIO_COLOR: Record<string, string> = { low: "text-muted-foreground", normal: "text-muted-foreground", high: "text-warning", urgent: "text-danger" };

export const Route = createFileRoute("/app/tickets")({
  head: () => ({ meta: [{ title: "Tickets — OpsPilot" }] }),
  component: Tickets,
});

function Tickets() {
  const { orgId } = useCurrentOrg();
  const { user } = useAuth();
  const qc = useQueryClient();
  const [openCreate, setOpenCreate] = useState(false);
  const [filter, setFilter] = useState<string>("all");
  const [selected, setSelected] = useState<string | null>(null);

  const { data: tickets, isLoading } = useQuery({
    queryKey: ["tickets", orgId, filter],
    enabled: !!orgId,
    queryFn: async () => {
      let q = supabase.from("tickets").select("id, number, title, status, priority, created_at, customers(id, full_name), companies(id, name)")
        .eq("organization_id", orgId!).order("created_at", { ascending: false });
      if (filter !== "all") q = q.eq("status", filter as "open");
      const { data } = await q;
      return data ?? [];
    },
  });

  const { data: customers } = useQuery({
    queryKey: ["customers-simple", orgId], enabled: !!orgId,
    queryFn: async () => (await supabase.from("customers").select("id, full_name").eq("organization_id", orgId!).order("full_name")).data ?? [],
  });

  return (
    <AppShell title="Tickets" subtitle={`${tickets?.length ?? 0}`}
      actions={
        <Dialog open={openCreate} onOpenChange={setOpenCreate}>
          <DialogTrigger asChild><Button size="sm" className="gap-1"><Plus className="h-3.5 w-3.5" /> New ticket</Button></DialogTrigger>
          <CreateTicket customers={customers ?? []} onCreated={() => { setOpenCreate(false); qc.invalidateQueries({ queryKey: ["tickets"] }); }} currentUserId={user?.id ?? ""} />
        </Dialog>
      }>
      <div className="p-6 max-w-[1400px]">
        <div className="flex items-center gap-1 mb-3 text-xs">
          {(["all", ...STATUS] as const).map((s) => (
            <button key={s} onClick={() => setFilter(s)} className={`px-2.5 py-1 rounded capitalize ${filter === s ? "bg-primary/15 text-primary" : "text-muted-foreground hover:bg-accent/40"}`}>{s.replace(/_/g, " ")}</button>
          ))}
        </div>
        <div className="rounded-xl border border-border bg-surface overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium w-16">#</th>
                <th className="text-left px-4 py-2.5 font-medium">Title</th>
                <th className="text-left px-4 py-2.5 font-medium">Customer</th>
                <th className="text-left px-4 py-2.5 font-medium">Status</th>
                <th className="text-left px-4 py-2.5 font-medium">Priority</th>
                <th className="text-left px-4 py-2.5 font-medium">Created</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && <tr><td colSpan={6} className="p-8 text-center"><Loader2 className="h-4 w-4 animate-spin inline text-muted-foreground" /></td></tr>}
              {!isLoading && (tickets ?? []).length === 0 && <tr><td colSpan={6} className="p-12 text-center text-xs text-muted-foreground">No tickets.</td></tr>}
              {(tickets ?? []).map((t) => (
                <tr key={t.id} onClick={() => setSelected(t.id)} className="border-t border-border hover:bg-accent/30 cursor-pointer">
                  <td className="px-4 py-3 text-[13px] text-muted-foreground">#{t.number}</td>
                  <td className="px-4 py-3 text-[13px] font-medium">{t.title}</td>
                  <td className="px-4 py-3 text-[13px]">{t.customers?.full_name ?? "—"}</td>
                  <td className="px-4 py-3"><span className={`text-[11px] px-2 py-0.5 rounded capitalize ${STATUS_COLOR[t.status] ?? ""}`}>{t.status.replace(/_/g, " ")}</span></td>
                  <td className={`px-4 py-3 text-[12px] capitalize ${PRIO_COLOR[t.priority]}`}>{t.priority}</td>
                  <td className="px-4 py-3 text-[12px] text-muted-foreground">{relativeTime(t.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {selected && <TicketEditDialog ticketId={selected} onClose={() => setSelected(null)} onChange={() => qc.invalidateQueries({ queryKey: ["tickets"] })} />}
      </div>
    </AppShell>
  );
}

function CreateTicket({ customers, onCreated, currentUserId }: { customers: { id: string; full_name: string }[]; onCreated: () => void; currentUserId: string }) {
  const { orgId } = useCurrentOrg();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<typeof PRIO[number]>("normal");
  const [customer_id, setCustomer] = useState<string>("none");
  async function create() {
    if (!orgId || !title.trim()) return;
    const { error } = await supabase.from("tickets").insert({
      organization_id: orgId, title, description, priority,
      customer_id: customer_id === "none" ? null : customer_id, created_by: currentUserId,
    });
    if (error) return toast.error(error.message);
    onCreated();
    toast.success("Ticket created");
  }
  return (
    <DialogContent>
      <DialogHeader><DialogTitle>New ticket</DialogTitle></DialogHeader>
      <div className="space-y-3">
        <div><Label>Title</Label><Input value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <div><Label>Description</Label><Textarea value={description} onChange={(e) => setDescription(e.target.value)} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>Priority</Label>
            <Select value={priority} onValueChange={(v) => setPriority(v as typeof PRIO[number])}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{PRIO.map((p) => <SelectItem key={p} value={p} className="capitalize">{p}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div>
            <Label>Customer</Label>
            <Select value={customer_id} onValueChange={setCustomer}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">— None —</SelectItem>
                {customers.map((c) => <SelectItem key={c.id} value={c.id}>{c.full_name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>
      <DialogFooter><Button onClick={create} disabled={!title.trim()}>Create</Button></DialogFooter>
    </DialogContent>
  );
}

function TicketEditDialog({ ticketId, onClose, onChange }: { ticketId: string; onClose: () => void; onChange: () => void }) {
  const qc = useQueryClient();
  const { data: t } = useQuery({
    queryKey: ["ticket", ticketId],
    queryFn: async () => (await supabase.from("tickets").select("*, customers(full_name)").eq("id", ticketId).maybeSingle()).data,
  });
  const { data: comments } = useQuery({
    queryKey: ["ticket-comments", ticketId],
    queryFn: async () => (await supabase.from("ticket_comments").select("*").eq("ticket_id", ticketId).order("created_at")).data ?? [],
  });
  const [comment, setComment] = useState("");

  async function update(patch: Record<string, unknown>) {
    await supabase.from("tickets").update(patch as never).eq("id", ticketId);
    qc.invalidateQueries({ queryKey: ["ticket", ticketId] });
    onChange();
  }
  async function addComment() {
    if (!t || !comment.trim()) return;
    await supabase.from("ticket_comments").insert({ ticket_id: ticketId, organization_id: t.organization_id, body: comment, is_internal: true });
    setComment("");
    qc.invalidateQueries({ queryKey: ["ticket-comments", ticketId] });
  }

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-w-2xl">
        <DialogHeader><DialogTitle>{t ? `#${t.number} · ${t.title}` : "Ticket"}</DialogTitle></DialogHeader>
        {!t ? <div className="p-8 flex justify-center"><Loader2 className="h-4 w-4 animate-spin" /></div> : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Status</Label>
                <Select value={t.status} onValueChange={(v) => update({ status: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{STATUS.map((s) => <SelectItem key={s} value={s} className="capitalize">{s.replace(/_/g, " ")}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <Label>Priority</Label>
                <Select value={t.priority} onValueChange={(v) => update({ priority: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{PRIO.map((p) => <SelectItem key={p} value={p} className="capitalize">{p}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label>Description</Label>
              <div className="text-sm mt-1 whitespace-pre-wrap text-muted-foreground">{t.description || "—"}</div>
            </div>
            <div>
              <div className="text-xs uppercase tracking-wider text-muted-foreground mb-2">Comments</div>
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {(comments ?? []).map((c) => (
                  <div key={c.id} className="text-sm rounded border border-border bg-surface p-2">
                    <div className="text-[10px] text-muted-foreground uppercase mb-0.5">{relativeTime(c.created_at)}</div>
                    <div>{c.body}</div>
                  </div>
                ))}
              </div>
              <div className="flex gap-2 mt-2">
                <Input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Add internal comment…" />
                <Button size="sm" onClick={addComment} disabled={!comment.trim()}>Post</Button>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
