import { createFileRoute, Link } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentOrg } from "@/lib/auth";
import { toast } from "sonner";
import { Loader2, ArrowLeft } from "lucide-react";

export const Route = createFileRoute("/app/settings/notifications")({
  head: () => ({ meta: [{ title: "Notifications — OpsPilot" }] }),
  component: NotificationsPage,
});

type Row = {
  organization_id: string;
  notification_email: string | null;
  slack_webhook_url: string | null;
  notify_on_escalation: boolean;
};

function NotificationsPage() {
  const { orgId, membership } = useCurrentOrg();
  const qc = useQueryClient();
  const canEdit = ["owner", "admin", "manager"].includes(membership?.role ?? "");

  const { data, isLoading } = useQuery({
    queryKey: ["org_notify", orgId],
    enabled: !!orgId,
    queryFn: async (): Promise<Row | null> => {
      const { data, error } = await supabase
        .from("org_notification_settings")
        .select("organization_id, notification_email, slack_webhook_url, notify_on_escalation")
        .eq("organization_id", orgId!)
        .maybeSingle();
      if (error) throw error;
      return (data as Row | null) ?? null;
    },
  });

  const [form, setForm] = useState<Partial<Row>>({});
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    setForm({
      notification_email: data?.notification_email ?? "",
      slack_webhook_url: data?.slack_webhook_url ?? "",
      notify_on_escalation: data?.notify_on_escalation ?? true,
    });
  }, [data?.organization_id, data?.notification_email, data?.slack_webhook_url, data?.notify_on_escalation]);

  async function save() {
    if (!orgId) return;
    const email = (form.notification_email ?? "").trim() || null;
    const slack = (form.slack_webhook_url ?? "").trim() || null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return toast.error("Enter a valid email");
    if (slack && !/^https:\/\/hooks\.slack\.com\//.test(slack)) return toast.error("Slack URL must start with https://hooks.slack.com/");
    setSaving(true);
    const { error } = await supabase.from("org_notification_settings").upsert({
      organization_id: orgId,
      notification_email: email,
      slack_webhook_url: slack,
      notify_on_escalation: form.notify_on_escalation ?? true,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success("Notifications updated");
    await qc.invalidateQueries({ queryKey: ["org_notify", orgId] });
  }

  async function sendTest() {
    const slack = (form.slack_webhook_url ?? "").trim();
    if (!slack) return toast.error("Add a Slack webhook first");
    setTesting(true);
    try {
      const res = await fetch(slack, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: "✅ OpsPilot test alert — your Slack webhook is wired up." }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      toast.success("Test sent to Slack");
    } catch (e) {
      toast.error(`Test failed: ${(e as Error).message}`);
    } finally {
      setTesting(false);
    }
  }

  if (!orgId || isLoading) {
    return (
      <AppShell title="Notifications">
        <div className="p-8 flex items-center justify-center"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>
      </AppShell>
    );
  }

  return (
    <AppShell title="Notifications">
      <div className="p-6 max-w-2xl">
        <Link to="/app/settings" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground mb-3"><ArrowLeft className="h-3 w-3" /> Settings</Link>
        <h2 className="font-display text-2xl font-semibold tracking-tight">Notifications</h2>
        <p className="text-sm text-muted-foreground mt-1">Get alerted when the AI escalates a live chat and a human is needed.</p>

        <div className="mt-6 rounded-xl border border-border bg-surface p-5 space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-medium">AI escalation alerts</div>
              <div className="text-xs text-muted-foreground">Send an alert whenever the AI hands a conversation to a human.</div>
            </div>
            <Switch
              checked={form.notify_on_escalation ?? true}
              onCheckedChange={(v) => setForm((f) => ({ ...f, notify_on_escalation: v }))}
              disabled={!canEdit}
            />
          </div>

          <div className="space-y-2">
            <Label>Notification email</Label>
            <Input
              type="email"
              placeholder="ops@yourcompany.com"
              value={form.notification_email ?? ""}
              onChange={(e) => setForm((f) => ({ ...f, notification_email: e.target.value }))}
              disabled={!canEdit}
            />
            <p className="text-xs text-muted-foreground">Sent via OpsPilot's outbound email. Leave empty to disable.</p>
          </div>

          <div className="space-y-2">
            <Label>Slack incoming webhook</Label>
            <Input
              type="url"
              placeholder="https://hooks.slack.com/services/..."
              value={form.slack_webhook_url ?? ""}
              onChange={(e) => setForm((f) => ({ ...f, slack_webhook_url: e.target.value }))}
              disabled={!canEdit}
            />
            <p className="text-xs text-muted-foreground">Create one in Slack: <span className="font-mono">Apps → Incoming Webhooks → Add to Slack</span>, then paste the URL here.</p>
          </div>

          <div className="flex items-center gap-2">
            <Button onClick={save} disabled={!canEdit || saving}>{saving ? "Saving…" : "Save changes"}</Button>
            <Button variant="outline" onClick={sendTest} disabled={testing || !form.slack_webhook_url}>{testing ? "Sending…" : "Send Slack test"}</Button>
            {!canEdit && <span className="text-xs text-muted-foreground">Owners, admins, and managers can edit.</span>}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
