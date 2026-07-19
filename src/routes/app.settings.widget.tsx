// Chat widget configuration: embed snippet, allowed domains, branding, and visitor gating.
import { createFileRoute, Link } from "@tanstack/react-router";
import { AppShell, EmptyState } from "@/components/app-shell";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentOrg } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { MessageCircle, Loader2, Copy, ExternalLink, Radio } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/app/settings/widget")({
  head: () => ({ meta: [{ title: "Chat widget — OpsPilot" }] }),
  component: WidgetSettingsPage,
});

function WidgetSettingsPage() {
  const { orgId } = useCurrentOrg();
  const qc = useQueryClient();
  const [selected, setSelected] = useState<string | null>(null);

  const { data: accounts, isLoading } = useQuery({
    queryKey: ["chat-channel-accounts", orgId],
    enabled: !!orgId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("channel_accounts")
        .select("id, name, status")
        .eq("organization_id", orgId!)
        .eq("channel", "live_chat")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  useEffect(() => {
    if (!selected && accounts && accounts.length > 0) setSelected(accounts[0].id);
  }, [accounts, selected]);

  const { data: widget, isLoading: loadingWidget } = useQuery({
    queryKey: ["chat-widget-settings", selected],
    enabled: !!selected,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("chat_widget_settings")
        .select("*")
        .eq("channel_account_id", selected!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  if (!orgId) return null;

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto p-8 space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-xs text-muted-foreground mb-1">
              <Link to="/app/settings" className="hover:text-foreground">Settings</Link> · Chat widget
            </div>
            <h1 className="text-2xl font-semibold tracking-tight">Chat widget</h1>
            <p className="text-sm text-muted-foreground mt-1">Configure your embeddable live chat.</p>
          </div>
          <Button variant="outline" asChild>
            <Link to="/app/settings/channels"><Radio className="h-4 w-4 mr-2" />Channel accounts</Link>
          </Button>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : !accounts || accounts.length === 0 ? (
          <EmptyState
            icon={MessageCircle}
            title="No live chat channels yet"
            body="Create a Live chat channel account first to configure a widget."
            action={<Button asChild><Link to="/app/settings/channels">Go to Channels</Link></Button>}
          />
        ) : (
          <>
            {accounts.length > 1 && (
              <div className="flex gap-2 flex-wrap">
                {accounts.map((a) => (
                  <Button
                    key={a.id}
                    size="sm"
                    variant={selected === a.id ? "default" : "outline"}
                    onClick={() => setSelected(a.id)}
                  >
                    {a.name}
                  </Button>
                ))}
              </div>
            )}
            {loadingWidget ? (
              <div className="flex items-center justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
            ) : widget ? (
              <WidgetEditor widget={widget} onSaved={() => qc.invalidateQueries({ queryKey: ["chat-widget-settings", selected] })} />
            ) : (
              <EmptyState
                icon={MessageCircle}
                title="No widget configuration"
                body="Widget settings weren't created for this channel yet."
              />
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}

function WidgetEditor({ widget, onSaved }: { widget: any; onSaved: () => void }) {
  const [enabled, setEnabled] = useState<boolean>(!!widget.enabled);
  const [welcomeTitle, setWelcomeTitle] = useState<string>(widget.welcome_title ?? "");
  const [welcomeMessage, setWelcomeMessage] = useState<string>(widget.welcome_message ?? "");
  const [offlineMessage, setOfflineMessage] = useState<string>(widget.offline_message ?? "");
  const [brandColor, setBrandColor] = useState<string>(widget.brand_color ?? "#0f172a");
  const [launcherPosition, setLauncherPosition] = useState<string>(widget.launcher_position ?? "bottom-right");
  const [allowedDomainsText, setAllowedDomainsText] = useState<string>((widget.allowed_domains ?? []).join("\n"));
  const [requireName, setRequireName] = useState<boolean>(!!widget.require_name);
  const [requireEmail, setRequireEmail] = useState<boolean>(!!widget.require_email);
  const [saving, setSaving] = useState(false);

  const origin = typeof window !== "undefined" ? window.location.origin : "https://your-app.lovable.app";
  const snippet = useMemo(() =>
    `<script src="${origin}/api/public/widget.js" data-opspilot-key="${widget.public_key}" defer></script>`,
  [origin, widget.public_key]);

  async function save() {
    setSaving(true);
    const allowed = allowedDomainsText.split(/[\n,]+/).map((s) => s.trim().replace(/^https?:\/\//, "").replace(/\/$/, "")).filter(Boolean);
    const { error } = await supabase
      .from("chat_widget_settings")
      .update({
        enabled,
        welcome_title: welcomeTitle || null,
        welcome_message: welcomeMessage || null,
        offline_message: offlineMessage || null,
        brand_color: brandColor,
        launcher_position: launcherPosition,
        allowed_domains: allowed,
        require_name: requireName,
        require_email: requireEmail,
      } as never)
      .eq("channel_account_id", widget.channel_account_id);
    setSaving(false);
    if (error) toast.error(error.message);
    else { toast.success("Widget updated"); onSaved(); }
  }

  return (
    <div className="space-y-8">
      {/* Embed snippet */}
      <section className="rounded-xl border border-border bg-surface p-6 space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold">Install snippet</h2>
            <p className="text-xs text-muted-foreground">Paste this before <code>&lt;/body&gt;</code> on every page you want the widget.</p>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => { navigator.clipboard.writeText(snippet); toast.success("Copied"); }}>
              <Copy className="h-3.5 w-3.5 mr-1.5" />Copy
            </Button>
            <Button size="sm" variant="outline" asChild>
              <a href={`/widget/embed?key=${widget.public_key}`} target="_blank" rel="noreferrer">
                <ExternalLink className="h-3.5 w-3.5 mr-1.5" />Preview
              </a>
            </Button>
          </div>
        </div>
        <pre className="text-xs bg-background border border-border rounded-lg p-3 overflow-x-auto whitespace-pre-wrap break-all">{snippet}</pre>
        <p className="text-xs text-muted-foreground">Public key: <code>{widget.public_key}</code></p>
      </section>

      {/* Availability */}
      <section className="rounded-xl border border-border bg-surface p-6 space-y-4">
        <h2 className="text-sm font-semibold">Availability</h2>
        <div className="flex items-center justify-between">
          <div>
            <Label>Widget enabled</Label>
            <p className="text-xs text-muted-foreground">Turn the widget on or off across all sites.</p>
          </div>
          <Switch checked={enabled} onCheckedChange={setEnabled} />
        </div>
        <div className="space-y-1.5">
          <Label>Allowed domains</Label>
          <Textarea
            rows={4}
            placeholder="acme.com&#10;support.acme.com"
            value={allowedDomainsText}
            onChange={(e) => setAllowedDomainsText(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">One per line. Subdomains are matched automatically. Leave empty to allow all (not recommended).</p>
        </div>
      </section>

      {/* Branding */}
      <section className="rounded-xl border border-border bg-surface p-6 space-y-4">
        <h2 className="text-sm font-semibold">Branding</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label>Header title</Label>
            <Input value={welcomeTitle} onChange={(e) => setWelcomeTitle(e.target.value)} placeholder="How can we help?" />
          </div>
          <div className="space-y-1.5">
            <Label>Brand color</Label>
            <div className="flex gap-2 items-center">
              <input type="color" value={brandColor} onChange={(e) => setBrandColor(e.target.value)} className="h-10 w-14 rounded border border-border bg-background cursor-pointer" />
              <Input value={brandColor} onChange={(e) => setBrandColor(e.target.value)} />
            </div>
          </div>
          <div className="md:col-span-2 space-y-1.5">
            <Label>Welcome message</Label>
            <Textarea rows={2} value={welcomeMessage} onChange={(e) => setWelcomeMessage(e.target.value)} placeholder="We usually reply in a few minutes." />
          </div>
          <div className="md:col-span-2 space-y-1.5">
            <Label>Offline message</Label>
            <Textarea rows={2} value={offlineMessage} onChange={(e) => setOfflineMessage(e.target.value)} placeholder="We're away right now — leave your email and we'll get back to you." />
          </div>
        </div>
      </section>

      {/* Gating */}
      <section className="rounded-xl border border-border bg-surface p-6 space-y-4">
        <h2 className="text-sm font-semibold">Before starting a chat</h2>
        <div className="flex items-center justify-between">
          <div><Label>Ask for name</Label><p className="text-xs text-muted-foreground">Visitor provides a name before the first message.</p></div>
          <Switch checked={requireName} onCheckedChange={setRequireName} />
        </div>
        <div className="flex items-center justify-between">
          <div><Label>Ask for email</Label><p className="text-xs text-muted-foreground">Required for follow-up if the conversation is escalated.</p></div>
          <Switch checked={requireEmail} onCheckedChange={setRequireEmail} />
        </div>
      </section>

      <div className="flex justify-end">
        <Button onClick={save} disabled={saving}>{saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}Save changes</Button>
      </div>
    </div>
  );
}
