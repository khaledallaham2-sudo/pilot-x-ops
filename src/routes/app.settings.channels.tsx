import { createFileRoute, Link } from "@tanstack/react-router";
import { AppShell, EmptyState } from "@/components/app-shell";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentOrg } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Mail, MessageCircle, Globe, Phone, Instagram, Plus, Radio, Trash2, Settings2, Loader2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

export const Route = createFileRoute("/app/settings/channels")({
  head: () => ({ meta: [{ title: "Channels — OpsPilot" }] }),
  component: ChannelsPage,
});

type Channel = "email" | "chat" | "live_chat" | "sms" | "voice" | "social" | "api" | "portal" | "customer_portal" | "whatsapp" | "instagram" | "messenger";

const CHANNEL_META: Record<string, { label: string; icon: typeof Mail; description: string }> = {
  email: { label: "Email", icon: Mail, description: "Route inbound email to a shared inbox and reply from OpsPilot." },
  live_chat: { label: "Live chat", icon: MessageCircle, description: "Embed the OpsPilot chat widget on your site." },
  customer_portal: { label: "Customer portal", icon: Globe, description: "Branded portal for authenticated customers." },
  sms: { label: "SMS", icon: Phone, description: "Inbound and outbound SMS conversations." },
  whatsapp: { label: "WhatsApp", icon: MessageCircle, description: "Connect a WhatsApp Business number." },
  instagram: { label: "Instagram", icon: Instagram, description: "Instagram DMs and story replies." },
  messenger: { label: "Messenger", icon: MessageCircle, description: "Facebook Page inbox." },
  voice: { label: "Voice", icon: Phone, description: "Inbound calls and voicemail." },
};

const AVAILABLE_CHANNELS: Channel[] = ["email", "live_chat", "customer_portal", "sms", "whatsapp"];

function ChannelsPage() {
  const { orgId } = useCurrentOrg();
  const qc = useQueryClient();
  const [creating, setCreating] = useState<Channel | null>(null);
  const [editing, setEditing] = useState<string | null>(null);

  const { data: accounts, isLoading } = useQuery({
    queryKey: ["channel-accounts", orgId],
    enabled: !!orgId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("channel_accounts")
        .select("id, channel, name, status, configuration, default_ai_mode, connected_at, last_error, created_at")
        .eq("organization_id", orgId!)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const grouped = useMemo(() => {
    const map = new Map<string, typeof accounts>();
    for (const a of accounts ?? []) {
      const arr = map.get(a.channel) ?? [];
      arr.push(a);
      map.set(a.channel, arr as typeof accounts);
    }
    return map;
  }, [accounts]);

  async function removeAccount(id: string) {
    if (!confirm("Delete this channel? Conversations will remain but incoming messages stop.")) return;
    const { error } = await supabase.from("channel_accounts").delete().eq("id", id);
    if (error) toast.error(error.message);
    else {
      toast.success("Channel removed");
      qc.invalidateQueries({ queryKey: ["channel-accounts", orgId] });
    }
  }

  return (
    <AppShell title="Channels">
      <div className="p-6 max-w-5xl mx-auto space-y-8">
        <div>
          <div className="flex items-center gap-3">
            <Link to="/app/settings" className="text-sm text-muted-foreground hover:text-foreground">Settings</Link>
            <span className="text-muted-foreground">/</span>
            <h1 className="font-display text-2xl font-semibold tracking-tight">Channels</h1>
          </div>
          <p className="text-sm text-muted-foreground mt-2">
            Connect the surfaces your customers reach you on. Each channel routes into the unified inbox.
          </p>
        </div>

        <section>
          <h2 className="text-xs uppercase tracking-widest text-muted-foreground font-medium mb-3">Available</h2>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
            {AVAILABLE_CHANNELS.map((ch) => {
              const meta = CHANNEL_META[ch];
              const Icon = meta.icon;
              const count = grouped.get(ch)?.length ?? 0;
              return (
                <button
                  key={ch}
                  onClick={() => setCreating(ch)}
                  className="text-left rounded-xl border border-border bg-surface p-4 hover:border-primary/40 hover:bg-accent/40 transition-colors group"
                >
                  <div className="flex items-start justify-between">
                    <div className="w-9 h-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                      <Icon className="w-4.5 h-4.5" />
                    </div>
                    {count > 0 && <span className="text-[10px] uppercase tracking-widest text-primary bg-primary/10 rounded-full px-2 py-0.5">{count} connected</span>}
                  </div>
                  <div className="mt-3 font-medium">{meta.label}</div>
                  <div className="text-xs text-muted-foreground mt-1 line-clamp-2">{meta.description}</div>
                  <div className="mt-3 text-[11px] text-primary opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1"><Plus className="w-3 h-3" /> Add {meta.label.toLowerCase()}</div>
                </button>
              );
            })}
          </div>
        </section>

        <section>
          <h2 className="text-xs uppercase tracking-widest text-muted-foreground font-medium mb-3">Connected channels</h2>
          {isLoading ? (
            <div className="text-sm text-muted-foreground">Loading…</div>
          ) : !accounts || accounts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border">
              <EmptyState icon={Radio} title="No channels yet" body="Add your first channel above to start receiving conversations." />
            </div>
          ) : (
            <div className="rounded-xl border border-border bg-surface overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="text-left px-4 py-2.5">Name</th>
                    <th className="text-left px-4 py-2.5">Channel</th>
                    <th className="text-left px-4 py-2.5">Status</th>
                    <th className="text-left px-4 py-2.5">AI mode</th>
                    <th className="text-right px-4 py-2.5">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {accounts.map((a) => {
                    const meta = CHANNEL_META[a.channel] ?? { label: a.channel, icon: Radio, description: "" };
                    const Icon = meta.icon;
                    return (
                      <tr key={a.id} className="border-t border-border">
                        <td className="px-4 py-3 text-[13px] font-medium flex items-center gap-2">
                          <Icon className="w-4 h-4 text-muted-foreground" />
                          {a.name}
                        </td>
                        <td className="px-4 py-3 text-[13px] text-muted-foreground">{meta.label}</td>
                        <td className="px-4 py-3">
                          <StatusPill status={a.status} error={a.last_error} />
                        </td>
                        <td className="px-4 py-3 text-[13px] text-muted-foreground">{a.default_ai_mode ?? "copilot"}</td>
                        <td className="px-4 py-3 text-right">
                          <Button variant="ghost" size="sm" onClick={() => setEditing(a.id)}><Settings2 className="w-3.5 h-3.5" /></Button>
                          <Button variant="ghost" size="sm" onClick={() => removeAccount(a.id)}><Trash2 className="w-3.5 h-3.5 text-destructive" /></Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {creating && (
        <CreateChannelDialog channel={creating} onClose={() => setCreating(null)} onCreated={(id) => { setCreating(null); setEditing(id); qc.invalidateQueries({ queryKey: ["channel-accounts", orgId] }); }} />
      )}
      {editing && (
        <EditChannelDialog accountId={editing} onClose={() => { setEditing(null); qc.invalidateQueries({ queryKey: ["channel-accounts", orgId] }); }} />
      )}
    </AppShell>
  );
}

function StatusPill({ status, error }: { status: string; error: string | null }) {
  const map: Record<string, string> = {
    active: "bg-emerald-500/10 text-emerald-500 border-emerald-500/20",
    draft: "bg-muted text-muted-foreground border-border",
    needs_attention: "bg-amber-500/10 text-amber-600 border-amber-500/20",
    disabled: "bg-muted text-muted-foreground border-border",
    error: "bg-destructive/10 text-destructive border-destructive/20",
  };
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${map[status] ?? map.draft}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${status === "active" ? "bg-emerald-500" : status === "needs_attention" || status === "error" ? "bg-amber-500" : "bg-muted-foreground"}`} />
      {status.replace(/_/g, " ")}
      {error && <span className="ml-1 text-[10px] opacity-70" title={error}>·</span>}
    </span>
  );
}

function CreateChannelDialog({ channel, onClose, onCreated }: { channel: Channel; onClose: () => void; onCreated: (id: string) => void }) {
  const { orgId } = useCurrentOrg();
  const meta = CHANNEL_META[channel] ?? { label: channel, icon: Radio, description: "" };
  const [name, setName] = useState(meta.label);
  const [supportEmail, setSupportEmail] = useState("");
  const [busy, setBusy] = useState(false);

  async function create() {
    if (!orgId) return;
    if (channel === "email" && !supportEmail.trim()) {
      toast.error("Support address is required");
      return;
    }
    setBusy(true);
    try {
      const { data: acct, error } = await supabase
        .from("channel_accounts")
        .insert({
          organization_id: orgId,
          channel: channel as never,
          name: name.trim() || meta.label,
          status: "draft" as const,
          configuration: {} as never,
        } as never)
        .select("id")
        .maybeSingle();
      if (error || !acct) throw error ?? new Error("Failed to create");

      if (channel === "email") {
        const domain = supportEmail.split("@")[1] ?? "";
        const { error: sErr } = await supabase.from("email_channel_settings").insert({
          channel_account_id: acct.id,
          organization_id: orgId,
          support_address: supportEmail.trim().toLowerCase(),
          sending_domain: domain,
          provider: "resend",
        } as never);
        if (sErr) {
          // Roll back the account row so a failed settings insert does not orphan it.
          await supabase.from("channel_accounts").delete().eq("id", acct.id);
          throw sErr;
        }
      }
      toast.success(`${meta.label} channel created`);
      onCreated(acct.id);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Failed to create");
    } finally { setBusy(false); }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Add {meta.label} channel</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">{meta.description}</p>
          <div className="space-y-2">
            <Label>Display name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Support" />
          </div>
          {channel === "email" && (
            <>
              <div className="space-y-2">
                <Label>Support address</Label>
                <Input value={supportEmail} onChange={(e) => setSupportEmail(e.target.value)} placeholder="support@yourdomain.com" type="email" />
                <p className="text-xs text-muted-foreground">Email sent here will land in the unified inbox once your domain is verified.</p>
              </div>
            </>
          )}
          {channel !== "email" && (
            <div className="rounded-md bg-muted/40 border border-border p-3 text-xs text-muted-foreground">
              This channel type is coming soon. The account will be created in draft mode; provider connection UI ships next.
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={create} disabled={busy}>{busy && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}Create</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditChannelDialog({ accountId, onClose }: { accountId: string; onClose: () => void }) {
  const { orgId } = useCurrentOrg();
  const [busy, setBusy] = useState(false);

  const { data: acct } = useQuery({
    queryKey: ["channel-account", accountId],
    queryFn: async () => {
      const { data } = await supabase.from("channel_accounts").select("*").eq("id", accountId).maybeSingle();
      return data;
    },
  });
  const { data: emailSettings } = useQuery({
    queryKey: ["channel-email-settings", accountId],
    enabled: acct?.channel === "email",
    queryFn: async () => {
      const { data } = await supabase.from("email_channel_settings").select("*").eq("channel_account_id", accountId).maybeSingle();
      return data;
    },
  });

  const [name, setName] = useState("");
  const [status, setStatus] = useState("draft");
  const [aiMode, setAiMode] = useState<string>("copilot");
  const [supportAddr, setSupportAddr] = useState("");
  const [replyName, setReplyName] = useState("");
  const [signatureHtml, setSignatureHtml] = useState("");

  const acctInitFor = useRef<string | null>(null);
  useEffect(() => {
    if (acct?.id === accountId && acctInitFor.current !== accountId) {
      acctInitFor.current = accountId;
      setName(acct.name);
      setStatus(acct.status);
      setAiMode(acct.default_ai_mode ?? "copilot");
    }
  }, [acct, accountId]);
  const settingsInitFor = useRef<string | null>(null);
  useEffect(() => {
    if (emailSettings && settingsInitFor.current !== accountId) {
      settingsInitFor.current = accountId;
      setSupportAddr(emailSettings.support_address);
      setReplyName(emailSettings.reply_from_name ?? "");
      setSignatureHtml(emailSettings.signature_html ?? "");
    }
  }, [emailSettings, accountId]);

  async function save() {
    if (!orgId || !acct) return;
    setBusy(true);
    try {
      const { error } = await supabase
        .from("channel_accounts")
        .update({ name, status: status as never, default_ai_mode: aiMode as never } as never)
        .eq("id", accountId);
      if (error) throw error;
      if (acct.channel === "email") {
        const { error: sErr } = await supabase
          .from("email_channel_settings")
          .upsert({
            channel_account_id: accountId,
            organization_id: orgId,
            support_address: supportAddr.trim().toLowerCase(),
            reply_from_name: replyName.trim() || null,
            signature_html: signatureHtml.trim() || null,
          } as never, { onConflict: "channel_account_id" });
        if (sErr) throw sErr;
      }
      toast.success("Channel saved");
      onClose();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Failed to save");
    } finally { setBusy(false); }
  }

  if (!acct) return null;
  const meta = CHANNEL_META[acct.channel] ?? { label: acct.channel, icon: Radio, description: "" };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader><DialogTitle>Configure {meta.label}</DialogTitle></DialogHeader>
        <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-2">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label>Display name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Status</Label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="draft">Draft</SelectItem>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="needs_attention">Needs attention</SelectItem>
                  <SelectItem value="disabled">Disabled</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2 col-span-2">
              <Label>Default AI mode</Label>
              <Select value={aiMode} onValueChange={setAiMode}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="human">Human only</SelectItem>
                  <SelectItem value="copilot">Copilot (drafts)</SelectItem>
                  <SelectItem value="ai_first">AI first (auto-reply with escalation)</SelectItem>
                  <SelectItem value="automated">Automated (AI handles end-to-end)</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">Applied to new conversations from this channel. Individual conversations can override.</p>
            </div>
          </div>

          {acct.channel === "email" && (
            <div className="space-y-4 border-t border-border pt-4">
              <div className="text-xs uppercase tracking-widest text-muted-foreground font-medium">Email settings</div>
              <div className="space-y-2">
                <Label>Support address</Label>
                <Input value={supportAddr} onChange={(e) => setSupportAddr(e.target.value)} type="email" />
              </div>
              <div className="space-y-2">
                <Label>Reply-from name</Label>
                <Input value={replyName} onChange={(e) => setReplyName(e.target.value)} placeholder="e.g. Acme Support" />
              </div>
              <div className="space-y-2">
                <Label>Signature (HTML)</Label>
                <Textarea value={signatureHtml} onChange={(e) => setSignatureHtml(e.target.value)} rows={4} placeholder='<p>— The Acme team</p>' />
              </div>
              <div className="rounded-md border border-border bg-muted/30 p-3 text-xs text-muted-foreground space-y-1">
                <div><strong className="text-foreground">Domain verification:</strong> {emailSettings?.domain_verified ? "verified" : "pending — set up your sending domain in Cloud → Emails."}</div>
                <div><strong className="text-foreground">Inbound:</strong> {emailSettings?.inbound_verified ? "receiving" : "point your inbound provider to /api/public/email/inbound with the webhook secret."}</div>
              </div>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={busy}>{busy && <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />}Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
