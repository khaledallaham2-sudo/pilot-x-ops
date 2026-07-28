import { createFileRoute, Link, Outlet, useRouterState } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentOrg } from "@/lib/auth";

export const Route = createFileRoute("/app/settings")({
  head: () => ({ meta: [{ title: "Settings — OpsPilot" }] }),
  component: Settings,
});

const NAV = ["General", "Workspace", "Channels", "Inbox", "AI", "Knowledge", "Team", "Roles & permissions", "Notifications", "Business hours", "SLA policies", "Customer portal", "Chat widget", "Integrations", "API keys", "Webhooks", "Billing", "Security", "Audit log", "Data & privacy"];


function Settings() {
  const [active, setActive] = useState("General");
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const hasChild = pathname !== "/app/settings" && pathname.startsWith("/app/settings/");
  if (hasChild) return <Outlet />;
  return (
    <AppShell title="Settings">
      <div className="grid grid-cols-[240px_1fr] h-full">
        <aside className="border-r border-border p-3 overflow-y-auto">
          {NAV.map((n) => (
            n === "Channels" ? (
              <Link key={n} to="/app/settings/channels" className="block w-full text-left px-2.5 py-1.5 rounded-md text-[13px] text-muted-foreground hover:bg-accent/60">{n}</Link>
            ) : n === "Chat widget" ? (
              <Link key={n} to="/app/settings/widget" className="block w-full text-left px-2.5 py-1.5 rounded-md text-[13px] text-muted-foreground hover:bg-accent/60">{n}</Link>
            ) : n === "API keys" ? (
              <Link key={n} to="/app/settings/api-keys" className="block w-full text-left px-2.5 py-1.5 rounded-md text-[13px] text-muted-foreground hover:bg-accent/60">{n}</Link>
            ) : n === "Webhooks" ? (
              <Link key={n} to="/app/webhooks" className="block w-full text-left px-2.5 py-1.5 rounded-md text-[13px] text-muted-foreground hover:bg-accent/60">{n}</Link>
            ) : n === "Notifications" ? (
              <Link key={n} to="/app/settings/notifications" className="block w-full text-left px-2.5 py-1.5 rounded-md text-[13px] text-muted-foreground hover:bg-accent/60">{n}</Link>
            ) : n === "Billing" ? (
              <Link key={n} to="/app/settings/billing" className="block w-full text-left px-2.5 py-1.5 rounded-md text-[13px] text-muted-foreground hover:bg-accent/60">{n}</Link>
            ) : (
              <button key={n} onClick={() => setActive(n)} className={`w-full text-left px-2.5 py-1.5 rounded-md text-[13px] ${active === n ? "bg-accent" : "text-muted-foreground hover:bg-accent/60"}`}>{n}</button>
            )
          ))}
        </aside>
        <div className="p-6 max-w-3xl">
          <h2 className="font-display text-2xl font-semibold tracking-tight">{active}</h2>
          <p className="text-sm text-muted-foreground mt-1">Configure your {active.toLowerCase()} settings.</p>
          {active === "General" && <GeneralSettings />}
          {active === "SLA policies" && (
            <div className="mt-6 rounded-xl border border-border bg-surface overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground"><tr><th className="text-left px-4 py-2.5">Priority</th><th className="text-left px-4 py-2.5">First response</th><th className="text-left px-4 py-2.5">Resolution</th></tr></thead>
                <tbody>
                  {[["Urgent", "15 min", "4 hours"], ["High", "1 hour", "8 hours"], ["Normal", "4 hours", "24 hours"], ["Low", "12 hours", "72 hours"]].map(([p, f, r]) => (
                    <tr key={p} className="border-t border-border"><td className="px-4 py-3 text-[13px]">{p}</td><td className="px-4 py-3 text-[13px]">{f}</td><td className="px-4 py-3 text-[13px]">{r}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {active === "Billing" && (
            <div className="mt-8 rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
              <div className="font-medium text-foreground mb-1">Billing has moved</div>
              <Link to="/app/settings/billing" className="text-primary hover:underline">Open Billing →</Link>
            </div>
          )}
          {active !== "General" && active !== "Billing" && active !== "SLA policies" && (
            <div className="mt-8 rounded-xl border border-dashed border-border p-12 text-center text-sm text-muted-foreground">
              <div className="font-medium text-foreground mb-1">{active} settings</div>
              Fine-grained controls for {active.toLowerCase()} will appear here.
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}

// ---------- General settings, bound to the real current organization ----------

type OrgRow = {
  id: string; name: string; website: string | null; industry: string | null;
  size: string | null; country: string | null; timezone: string | null;
  slug: string | null;
};

function GeneralSettings() {
  const { orgId, membership } = useCurrentOrg();
  const qc = useQueryClient();
  const canEdit = membership?.role === "owner" || membership?.role === "admin";

  const { data: org, isLoading } = useQuery({
    queryKey: ["organization", orgId],
    enabled: !!orgId,
    queryFn: async (): Promise<OrgRow | null> => {
      const { data, error } = await supabase
        .from("organizations")
        .select("id, name, website, industry, size, country, timezone, slug")
        .eq("id", orgId!)
        .maybeSingle();
      if (error) throw error;
      return (data as OrgRow | null) ?? null;
    },
  });

  const [form, setForm] = useState<Partial<OrgRow>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (org) {
      setForm({
        name: org.name ?? "",
        website: org.website ?? "",
        industry: org.industry ?? "",
        size: org.size ?? "",
        country: org.country ?? "",
        timezone: org.timezone ?? "",
      });
    }
  }, [org?.id, org?.name, org?.website, org?.industry, org?.size, org?.country, org?.timezone]);

  async function save() {
    if (!orgId) return;
    const name = (form.name ?? "").trim();
    if (name.length === 0) return toast.error("Workspace name is required");
    if (name.length > 200) return toast.error("Workspace name is too long");
    setSaving(true);
    const { error } = await supabase
      .from("organizations")
      .update({
        name,
        website: form.website?.trim() || null,
        industry: form.industry?.trim() || null,
        size: form.size?.trim() || null,
        country: form.country?.trim() || null,
        timezone: form.timezone?.trim() || null,
      })
      .eq("id", orgId);
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success("Workspace updated");
    await qc.invalidateQueries({ queryKey: ["organization", orgId] });
    await qc.invalidateQueries({ queryKey: ["orgs"] });
  }

  if (!orgId || isLoading) {
    return (
      <div className="mt-6 rounded-xl border border-border bg-surface p-8 flex items-center justify-center">
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="mt-6 space-y-4">
      <div className="rounded-xl border border-border bg-surface p-5 space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label>Workspace name</Label>
            <Input value={form.name ?? ""} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} disabled={!canEdit} />
          </div>
          <div className="space-y-2">
            <Label>Industry</Label>
            <Input value={form.industry ?? ""} onChange={(e) => setForm((f) => ({ ...f, industry: e.target.value }))} disabled={!canEdit} />
          </div>
          <div className="space-y-2">
            <Label>Website</Label>
            <Input value={form.website ?? ""} onChange={(e) => setForm((f) => ({ ...f, website: e.target.value }))} disabled={!canEdit} placeholder="example.com" />
          </div>
          <div className="space-y-2">
            <Label>Country</Label>
            <Input value={form.country ?? ""} onChange={(e) => setForm((f) => ({ ...f, country: e.target.value }))} disabled={!canEdit} />
          </div>
          <div className="space-y-2">
            <Label>Timezone</Label>
            <Input value={form.timezone ?? ""} onChange={(e) => setForm((f) => ({ ...f, timezone: e.target.value }))} disabled={!canEdit} placeholder="UTC" />
          </div>
          <div className="space-y-2">
            <Label>Team size</Label>
            <Input value={form.size ?? ""} onChange={(e) => setForm((f) => ({ ...f, size: e.target.value }))} disabled={!canEdit} />
          </div>
        </div>
        <div className="flex items-center gap-3">
          <Button onClick={save} disabled={!canEdit || saving}>{saving ? "Saving…" : "Save changes"}</Button>
          {!canEdit && <span className="text-xs text-muted-foreground">Owners and admins can edit workspace details.</span>}
        </div>
      </div>
      <div className="rounded-xl border border-border bg-surface p-5">
        <div className="text-xs uppercase tracking-wider text-muted-foreground mb-2">Workspace identifier</div>
        <div className="text-sm font-mono">{org?.slug ?? "—"}</div>
        <div className="text-xs text-muted-foreground mt-1">Used in your customer portal URL and API references.</div>
      </div>
    </div>
  );
}
