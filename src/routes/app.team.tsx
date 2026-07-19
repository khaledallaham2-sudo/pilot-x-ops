import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Plus, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth, useCurrentOrg } from "@/lib/auth";
import { toast } from "sonner";
import { initialsOf } from "@/lib/format";

const ROLES = ["owner","admin","manager","agent","viewer"] as const;

export const Route = createFileRoute("/app/team")({
  head: () => ({ meta: [{ title: "Team — OpsPilot" }] }),
  component: Team,
});

function Team() {
  const { orgId, membership } = useCurrentOrg();
  const { user } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<typeof ROLES[number]>("agent");
  const isAdmin = membership && ["owner","admin"].includes(membership.role);

  const { data: members, isLoading } = useQuery({
    queryKey: ["members", orgId],
    enabled: !!orgId,
    queryFn: async () => {
      const { data: mems } = await supabase.from("organization_members")
        .select("id, user_id, role, status, invited_email, created_at")
        .eq("organization_id", orgId!)
        .order("created_at");
      const ids = (mems ?? []).map((m) => m.user_id);
      const { data: profs } = ids.length
        ? await supabase.from("profiles").select("id, full_name, email").in("id", ids)
        : { data: [] as { id: string; full_name: string | null; email: string | null }[] };
      const byId = new Map((profs ?? []).map((p) => [p.id, p]));
      return (mems ?? []).map((m) => ({
        ...m,
        full_name: byId.get(m.user_id)?.full_name ?? null,
        email: byId.get(m.user_id)?.email ?? null,
      }));
    },
  });

  async function invite() {
    if (!orgId || !inviteEmail.trim()) return;
    // Placeholder invite: track invited email w/ status='invited'. Realizing user must be created is out of scope for this UI.
    const { error } = await supabase.from("organization_members").insert({
      organization_id: orgId, user_id: user!.id, role: inviteRole, status: "invited", invited_email: inviteEmail.trim(), invited_by: user!.id,
    });
    if (error) {
      if (/plan_limit_reached: team_seats/.test(error.message)) {
        return toast.error("Seat limit reached for your plan. Upgrade to invite more teammates.");
      }
      return toast.error(error.message);
    }
    setOpen(false); setInviteEmail("");
    qc.invalidateQueries({ queryKey: ["members"] });
    toast.success("Invite recorded. Ask the invitee to sign up with this email.");
  }

  async function changeRole(mid: string, role: string) {
    const { error } = await supabase.from("organization_members").update({ role: role as "owner" }).eq("id", mid);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["members"] });
  }

  return (
    <AppShell title="Team" subtitle={`${members?.length ?? 0} members`}
      actions={
        isAdmin && (
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild><Button size="sm" className="gap-1"><Plus className="h-3.5 w-3.5" /> Invite</Button></DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>Invite teammate</DialogTitle></DialogHeader>
              <div className="space-y-3">
                <div><Label>Email</Label><Input type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} /></div>
                <div>
                  <Label>Role</Label>
                  <Select value={inviteRole} onValueChange={(v) => setInviteRole(v as typeof ROLES[number])}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{ROLES.map((r) => <SelectItem key={r} value={r} className="capitalize">{r}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <p className="text-xs text-muted-foreground">The invitee should sign up with this email; they will appear as an active member once they confirm.</p>
              </div>
              <DialogFooter><Button onClick={invite} disabled={!inviteEmail.trim()}>Send invite</Button></DialogFooter>
            </DialogContent>
          </Dialog>
        )
      }>
      <div className="p-6 max-w-[1400px]">
        <div className="rounded-xl border border-border bg-surface overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium">Member</th>
                <th className="text-left px-4 py-2.5 font-medium">Role</th>
                <th className="text-left px-4 py-2.5 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {isLoading && <tr><td colSpan={3} className="p-8 text-center"><Loader2 className="h-4 w-4 animate-spin inline text-muted-foreground" /></td></tr>}
              {(members ?? []).map((m) => {
                const p = { full_name: m.full_name, email: m.email };
                return (
                  <tr key={m.id} className="border-t border-border">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <div className="h-7 w-7 rounded-full bg-gradient-to-br from-chart-4 to-primary text-[10px] font-semibold text-primary-foreground flex items-center justify-center">{initialsOf(p?.full_name ?? p?.email ?? m.invited_email ?? "?")}</div>
                        <div>
                          <div className="text-[13px]">{p?.full_name ?? m.invited_email ?? "Pending"}</div>
                          <div className="text-[11px] text-muted-foreground">{p?.email ?? m.invited_email}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {isAdmin ? (
                        <Select value={m.role} onValueChange={(v) => changeRole(m.id, v)}>
                          <SelectTrigger className="h-7 w-32 text-xs"><SelectValue /></SelectTrigger>
                          <SelectContent>{ROLES.map((r) => <SelectItem key={r} value={r} className="text-xs capitalize">{r}</SelectItem>)}</SelectContent>
                        </Select>
                      ) : (
                        <span className="text-[12px] capitalize">{m.role}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-[12px] capitalize text-muted-foreground">{m.status}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
