import { createFileRoute, useSearch, useNavigate } from "@tanstack/react-router";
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
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Plus, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { initialsOf, relativeTime } from "@/lib/format";
import { escapePostgrestContainsValue } from "@/lib/postgrest-escape";

export const Route = createFileRoute("/app/customers")({
  head: () => ({ meta: [{ title: "Customers — OpsPilot" }] }),
  validateSearch: (s: Record<string, unknown>) => ({ id: typeof s.id === "string" ? s.id : undefined }),
  component: Customers,
});

function Customers() {
  const { id } = useSearch({ from: "/app/customers" });
  const nav = useNavigate();
  const { orgId } = useCurrentOrg();
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [openCreate, setOpenCreate] = useState(false);

  const { data: customers, isLoading } = useQuery({
    queryKey: ["customers", orgId, q],
    enabled: !!orgId,
    queryFn: async () => {
      let query = supabase.from("customers").select("id, full_name, email, phone, location, created_at, companies(id, name)").eq("organization_id", orgId!).order("created_at", { ascending: false }).limit(100);
      if (q) { const s = escapePostgrestContainsValue(q); query = query.or(`full_name.ilike.${s},email.ilike.${s}`); }
      const { data } = await query;
      return data ?? [];
    },
  });

  const { data: companies } = useQuery({
    queryKey: ["companies-simple", orgId],
    enabled: !!orgId,
    queryFn: async () => (await supabase.from("companies").select("id, name").eq("organization_id", orgId!).order("name")).data ?? [],
  });

  async function createCustomer(input: { full_name: string; email: string; phone: string; location: string; company_id: string | null; notes: string }) {
    if (!orgId) return;
    const { error, data } = await supabase.from("customers").insert({ ...input, organization_id: orgId, company_id: input.company_id }).select("id").maybeSingle();
    if (error) return toast.error(error.message);
    setOpenCreate(false);
    qc.invalidateQueries({ queryKey: ["customers"] });
    if (data) nav({ to: "/app/customers", search: { id: data.id } as never });
    toast.success("Customer created");
  }

  const selected = customers?.find((c) => c.id === id);

  return (
    <AppShell title="Customers" subtitle={`${customers?.length ?? 0}`}
      actions={
        <Dialog open={openCreate} onOpenChange={setOpenCreate}>
          <DialogTrigger asChild><Button size="sm" className="gap-1"><Plus className="h-3.5 w-3.5" /> New customer</Button></DialogTrigger>
          <CustomerCreateDialog companies={companies ?? []} onCreate={createCustomer} />
        </Dialog>
      }>
      <div className="flex h-full">
        <div className="w-[420px] shrink-0 border-r border-border flex flex-col">
          <div className="p-3 border-b border-border">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" className="h-8 pl-8 text-sm" />
            </div>
          </div>
          <div className="flex-1 overflow-y-auto">
            {isLoading ? <div className="p-6 flex justify-center"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div> :
              (customers ?? []).length === 0 ? <div className="p-8 text-center text-xs text-muted-foreground">No customers yet. Create your first one.</div> :
              customers!.map((c) => (
                <button key={c.id} onClick={() => nav({ to: "/app/customers", search: { id: c.id } as never })} className={`w-full text-left px-3 py-2.5 border-b border-border hover:bg-accent/25 ${id === c.id ? "bg-accent/50" : ""}`}>
                  <div className="flex items-center gap-3">
                    <div className="h-8 w-8 rounded-full bg-gradient-to-br from-chart-4 to-primary text-[11px] font-semibold text-primary-foreground flex items-center justify-center">{initialsOf(c.full_name)}</div>
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium truncate">{c.full_name}</div>
                      <div className="text-[11px] text-muted-foreground truncate">{c.email} {c.companies && `· ${c.companies.name}`}</div>
                    </div>
                  </div>
                </button>
              ))
            }
          </div>
        </div>
        <div className="flex-1 min-w-0 overflow-y-auto">
          {selected ? <CustomerDetail key={selected.id} customerId={selected.id} companies={companies ?? []} /> : (
            <div className="p-12 text-center text-sm text-muted-foreground">Select a customer to view details.</div>
          )}
        </div>
      </div>
    </AppShell>
  );
}

function CustomerCreateDialog({ companies, onCreate }: { companies: { id: string; name: string }[]; onCreate: (i: { full_name: string; email: string; phone: string; location: string; company_id: string | null; notes: string }) => void }) {
  const [full_name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [location, setLoc] = useState("");
  const [company_id, setCompany] = useState<string>("none");
  const [notes, setNotes] = useState("");
  return (
    <DialogContent>
      <DialogHeader><DialogTitle>New customer</DialogTitle></DialogHeader>
      <div className="space-y-3">
        <div><Label>Full name</Label><Input value={full_name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>Email</Label><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <div><Label>Phone</Label><Input value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>Location</Label><Input value={location} onChange={(e) => setLoc(e.target.value)} /></div>
          <div>
            <Label>Company</Label>
            <Select value={company_id} onValueChange={setCompany}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">— None —</SelectItem>
                {companies.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div><Label>Notes</Label><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
      </div>
      <DialogFooter>
        <Button onClick={() => onCreate({ full_name, email, phone, location, company_id: company_id === "none" ? null : company_id, notes })} disabled={!full_name.trim()}>Create</Button>
      </DialogFooter>
    </DialogContent>
  );
}

function CustomerDetail({ customerId, companies }: { customerId: string; companies: { id: string; name: string }[] }) {
  const qc = useQueryClient();
  const { data: c } = useQuery({
    queryKey: ["customer", customerId],
    queryFn: async () => (await supabase.from("customers").select("*, companies(id, name)").eq("id", customerId).maybeSingle()).data,
  });
  const { data: convs } = useQuery({
    queryKey: ["customer-convs", customerId],
    queryFn: async () => (await supabase.from("conversations").select("id, subject, status, last_message_at, last_message_preview").eq("customer_id", customerId).order("last_message_at", { ascending: false }).limit(20)).data ?? [],
  });
  const { data: tickets } = useQuery({
    queryKey: ["customer-tickets", customerId],
    queryFn: async () => (await supabase.from("tickets").select("id, number, title, status, priority, created_at").eq("customer_id", customerId).order("created_at", { ascending: false }).limit(20)).data ?? [],
  });

  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ full_name: "", email: "", phone: "", location: "", company_id: "none", notes: "" });
  function startEdit() {
    if (!c) return;
    setForm({ full_name: c.full_name ?? "", email: c.email ?? "", phone: c.phone ?? "", location: c.location ?? "", company_id: c.company_id ?? "none", notes: c.notes ?? "" });
    setEditing(true);
  }
  async function save() {
    const { error } = await supabase.from("customers").update({ ...form, company_id: form.company_id === "none" ? null : form.company_id }).eq("id", customerId);
    if (error) return toast.error(error.message);
    setEditing(false);
    qc.invalidateQueries({ queryKey: ["customer", customerId] });
    qc.invalidateQueries({ queryKey: ["customers"] });
    toast.success("Saved");
  }

  if (!c) return <div className="p-12 flex justify-center"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>;

  return (
    <div className="p-6 max-w-3xl space-y-6">
      <div className="flex items-center gap-4">
        <div className="h-14 w-14 rounded-full bg-gradient-to-br from-chart-4 to-primary text-primary-foreground flex items-center justify-center text-lg font-semibold">{initialsOf(c.full_name)}</div>
        <div className="flex-1">
          <h2 className="font-display text-2xl font-semibold">{c.full_name}</h2>
          <div className="text-sm text-muted-foreground">{c.email} {c.companies && `· ${c.companies.name}`}</div>
        </div>
        {!editing && <Button size="sm" variant="outline" onClick={startEdit}>Edit</Button>}
      </div>

      {editing ? (
        <div className="rounded-xl border border-border bg-surface p-4 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Name</Label><Input value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></div>
            <div><Label>Email</Label><Input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
            <div><Label>Phone</Label><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
            <div><Label>Location</Label><Input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} /></div>
          </div>
          <div>
            <Label>Company</Label>
            <Select value={form.company_id} onValueChange={(v) => setForm({ ...form, company_id: v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">— None —</SelectItem>
                {companies.map((co) => <SelectItem key={co.id} value={co.id}>{co.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div><Label>Notes</Label><Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
          <div className="flex gap-2 justify-end">
            <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
            <Button onClick={save}>Save</Button>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-border bg-surface p-4 grid grid-cols-2 gap-3 text-sm">
          <div><div className="text-xs text-muted-foreground">Phone</div><div>{c.phone || "—"}</div></div>
          <div><div className="text-xs text-muted-foreground">Location</div><div>{c.location || "—"}</div></div>
          <div className="col-span-2"><div className="text-xs text-muted-foreground">Notes</div><div className="whitespace-pre-wrap">{c.notes || "—"}</div></div>
        </div>
      )}

      <div className="rounded-xl border border-border bg-surface">
        <div className="px-4 py-3 border-b border-border text-sm font-medium">Conversations</div>
        <div className="divide-y divide-border">
          {(convs ?? []).length === 0 && <div className="p-6 text-center text-xs text-muted-foreground">No conversations yet.</div>}
          {(convs ?? []).map((cv) => (
            <div key={cv.id} className="px-4 py-3 text-sm">
              <div className="flex items-center gap-2">
                <span className="font-medium">{cv.subject ?? "(no subject)"}</span>
                <span className="text-xs text-muted-foreground capitalize">· {cv.status}</span>
                <span className="ml-auto text-xs text-muted-foreground">{relativeTime(cv.last_message_at)}</span>
              </div>
              <div className="text-xs text-muted-foreground truncate">{cv.last_message_preview}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-border bg-surface">
        <div className="px-4 py-3 border-b border-border text-sm font-medium">Tickets</div>
        <div className="divide-y divide-border">
          {(tickets ?? []).length === 0 && <div className="p-6 text-center text-xs text-muted-foreground">No tickets yet.</div>}
          {(tickets ?? []).map((t) => (
            <div key={t.id} className="px-4 py-3 text-sm flex items-center gap-2">
              <span className="text-xs text-muted-foreground">#{t.number}</span>
              <span className="flex-1 truncate">{t.title}</span>
              <span className="text-xs text-muted-foreground capitalize">{t.status}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
