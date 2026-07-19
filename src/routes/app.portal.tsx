import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Palette, Globe, MessageSquare, ExternalLink, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentOrg } from "@/lib/auth";
import { toast } from "sonner";

export const Route = createFileRoute("/app/portal")({
  head: () => ({ meta: [{ title: "Customer Portal — OpsPilot" }] }),
  component: Portal,
});

type Settings = {
  organization_id: string;
  enabled: boolean;
  portal_name: string | null;
  logo_url: string | null;
  brand_color: string | null;
  welcome_message: string | null;
  support_description: string | null;
  support_email_display: string | null;
  kb_enabled: boolean;
  conversations_enabled: boolean;
  tickets_enabled: boolean;
  new_request_enabled: boolean;
  ai_assistant_enabled: boolean;
  ai_assistant_public: boolean;
  allow_public_indexing: boolean;
  require_auth_private: boolean;
};

const DEFAULTS: Omit<Settings, "organization_id"> = {
  enabled: false,
  portal_name: null,
  logo_url: null,
  brand_color: "#6366F1",
  welcome_message: "How can we help you today?",
  support_description: null,
  support_email_display: null,
  kb_enabled: true,
  conversations_enabled: true,
  tickets_enabled: true,
  new_request_enabled: true,
  ai_assistant_enabled: false,
  ai_assistant_public: false,
  allow_public_indexing: true,
  require_auth_private: true,
};

function Portal() {
  const { orgId: currentOrgId } = useCurrentOrg();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [orgSlug, setOrgSlug] = useState<string | null>(null);
  const [orgName, setOrgName] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!currentOrgId) return;
    (async () => {
      const { data: org } = await supabase.from("organizations").select("slug, name").eq("id", currentOrgId).maybeSingle();
      if (org) { setOrgSlug(org.slug); setOrgName(org.name); }
      const { data } = await supabase.from("portal_settings").select("*").eq("organization_id", currentOrgId).maybeSingle();
      setSettings(data ?? ({ organization_id: currentOrgId, ...DEFAULTS } as Settings));
    })();
  }, [currentOrgId]);

  async function save() {
    if (!settings || !currentOrgId) return;
    setSaving(true);
    const payload = { ...settings, organization_id: currentOrgId };
    const { error } = await supabase.from("portal_settings").upsert(payload as never, { onConflict: "organization_id" });
    setSaving(false);
    if (error) toast.error(error.message); else toast.success("Portal settings saved");
  }

  function patch<K extends keyof Settings>(key: K, value: Settings[K]) {
    setSettings((s) => s ? { ...s, [key]: value } : s);
  }

  if (!settings) return <AppShell title="Customer Portal"><div className="p-6 text-sm text-muted-foreground">Loading…</div></AppShell>;

  const portalUrl = orgSlug ? `${typeof window !== "undefined" ? window.location.origin : ""}/portal/${orgSlug}` : null;

  return (
    <AppShell
      title="Customer Portal"
      subtitle="A branded help center your customers will love"
      actions={
        <div className="flex items-center gap-2">
          {portalUrl && (
            <a href={portalUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
              <ExternalLink className="h-3.5 w-3.5" /> Open live portal
            </a>
          )}
          <Button size="sm" onClick={save} disabled={saving}>
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />}
            Save
          </Button>
        </div>
      }
    >
      <div className="p-6 max-w-[1400px] grid lg:grid-cols-[420px_1fr] gap-6">
        <div className="space-y-5">
          <div className="rounded-xl border border-border bg-surface p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="text-sm font-medium">Portal status</div>
              <label className="inline-flex items-center gap-2 text-xs">
                <input type="checkbox" checked={settings.enabled} onChange={(e) => patch("enabled", e.target.checked)} className="rounded" />
                {settings.enabled ? "Live" : "Disabled"}
              </label>
            </div>
            <div className="text-[11px] text-muted-foreground">
              {settings.enabled ? "Your portal is publicly reachable at the URL above." : "Customers cannot access the portal until it is enabled."}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-surface p-5 space-y-4">
            <div className="text-sm font-medium flex items-center gap-2"><Palette className="h-4 w-4" /> Branding</div>
            <div className="space-y-2"><Label>Portal name</Label><Input value={settings.portal_name ?? ""} placeholder={orgName ?? "Portal name"} onChange={(e) => patch("portal_name", e.target.value || null)} /></div>
            <div className="space-y-2"><Label>Logo URL</Label><Input value={settings.logo_url ?? ""} placeholder="https://…" onChange={(e) => patch("logo_url", e.target.value || null)} /></div>
            <div className="space-y-2"><Label>Brand color</Label>
              <div className="flex gap-2">
                <Input value={settings.brand_color ?? ""} onChange={(e) => patch("brand_color", e.target.value)} />
                <div className="h-9 w-9 rounded-md shrink-0 border border-border" style={{ background: settings.brand_color ?? "#6366F1" }} />
              </div>
            </div>
            <div className="space-y-2"><Label>Welcome message</Label><Input value={settings.welcome_message ?? ""} onChange={(e) => patch("welcome_message", e.target.value)} /></div>
            <div className="space-y-2"><Label>Support description</Label><Input value={settings.support_description ?? ""} placeholder="Short line shown on the portal home" onChange={(e) => patch("support_description", e.target.value || null)} /></div>
            <div className="space-y-2"><Label>Displayed support email</Label><Input value={settings.support_email_display ?? ""} placeholder="support@yourcompany.com" onChange={(e) => patch("support_email_display", e.target.value || null)} /></div>
          </div>

          <div className="rounded-xl border border-border bg-surface p-5 space-y-3">
            <div className="text-sm font-medium flex items-center gap-2"><MessageSquare className="h-4 w-4" /> Features</div>
            {([
              ["kb_enabled", "Knowledge Base"],
              ["conversations_enabled", "Customer conversation access"],
              ["tickets_enabled", "Customer ticket access"],
              ["new_request_enabled", "New support requests"],
              ["ai_assistant_enabled", "Portal AI assistant"],
              ["ai_assistant_public", "AI assistant available before sign-in"],
              ["allow_public_indexing", "Allow search engine indexing (KB only)"],
              ["require_auth_private", "Require sign-in for private customer data"],
            ] as const).map(([k, label]) => (
              <label key={k} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={Boolean(settings[k])} onChange={(e) => patch(k, e.target.checked as never)} className="rounded" />
                {label}
              </label>
            ))}
          </div>

          <div className="rounded-xl border border-border bg-surface p-5 space-y-2">
            <div className="text-sm font-medium flex items-center gap-2"><Globe className="h-4 w-4" /> Portal URL</div>
            <div className="text-xs text-muted-foreground break-all">{portalUrl ?? "Portal URL will appear after your organization slug is set."}</div>
            <div className="text-[11px] text-muted-foreground">Custom domain support is coming soon.</div>
          </div>
        </div>

        <div>
          <div className="text-xs uppercase tracking-widest text-muted-foreground mb-3">Live preview</div>
          <div className="rounded-xl border border-border bg-white text-slate-900 overflow-hidden shadow-2xl">
            <div className="h-14 border-b border-slate-200 flex items-center px-6 gap-3">
              {settings.logo_url ? (
                <img src={settings.logo_url} alt="" className="h-7 w-7 rounded-lg object-cover" />
              ) : (
                <div className="h-7 w-7 rounded-lg" style={{ background: settings.brand_color ?? "#6366F1" }} />
              )}
              <span className="font-semibold">{settings.portal_name || orgName || "Support Center"}</span>
              <div className="ml-auto flex items-center gap-4 text-sm text-slate-500">
                {settings.kb_enabled && <span>Knowledge</span>}
                {settings.tickets_enabled && <span>Tickets</span>}
                <button className="px-3 py-1 rounded-md text-white text-xs" style={{ background: settings.brand_color ?? "#6366F1" }}>Sign in</button>
              </div>
            </div>
            <div className="p-12 text-center" style={{ background: `linear-gradient(180deg, ${settings.brand_color ?? "#6366F1"}12, transparent)` }}>
              <h2 className="text-3xl font-semibold tracking-tight">{settings.welcome_message}</h2>
              {settings.support_description && <p className="mt-2 text-sm text-slate-500">{settings.support_description}</p>}
              <div className="mt-6 max-w-xl mx-auto"><input placeholder="Search for answers…" className="w-full h-11 px-4 rounded-lg border border-slate-300 bg-white" /></div>
            </div>
            <div className="p-8 grid grid-cols-3 gap-4 text-left">
              {[["Getting started", "Popular guides"], ["Billing & orders", "Manage your account"], ["Troubleshooting", "Fix common issues"]].map(([t, s]) => (
                <div key={t as string} className="p-4 border border-slate-200 rounded-lg">
                  <div className="text-sm font-semibold">{t}</div>
                  <div className="text-xs text-slate-500 mt-1">{s}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
