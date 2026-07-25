import { createFileRoute } from "@tanstack/react-router";
import { AppShell, EmptyState } from "@/components/app-shell";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useCurrentOrg } from "@/lib/auth";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Webhook, Plus, KeyRound, Send, RefreshCw, Trash2, Copy, Loader2 } from "lucide-react";
import { relativeTime } from "@/lib/format";
import {
  listWebhookEndpoints, createWebhookEndpoint, updateWebhookEndpoint,
  deleteWebhookEndpoint, rotateWebhookSecret, setWebhookSubscriptions,
  sendTestWebhook, retryWebhookDelivery, listWebhookDeliveries,
} from "@/lib/webhooks/webhooks.functions";

export const Route = createFileRoute("/app/webhooks")({
  head: () => ({ meta: [{ title: "Webhooks — OpsPilot" }] }),
  component: WebhooksPage,
});

const EVENT_CATALOG = [
  "organization.created",
  "customer.created", "customer.updated",
  "company.created",
  "conversation.created", "conversation.updated", "conversation.assigned",
  "conversation.closed", "conversation.escalated",
  "message.customer_created", "message.human_created", "message.ai_created",
  "ticket.created", "ticket.updated", "ticket.resolved",
  "task.created",
  "ai.escalated", "knowledge_gap.created",
  "agent.activated", "agent.paused",
  "portal.support_request_created", "portal.customer_replied",
] as const;

export function WebhooksPage() {
  const { orgId } = useCurrentOrg();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [secretModal, setSecretModal] = useState<{ endpoint_id: string; secret: string } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const listFn = useServerFn(listWebhookEndpoints);
  const createFn = useServerFn(createWebhookEndpoint);
  const updateFn = useServerFn(updateWebhookEndpoint);
  const deleteFn = useServerFn(deleteWebhookEndpoint);
  const rotateFn = useServerFn(rotateWebhookSecret);
  const subsFn = useServerFn(setWebhookSubscriptions);
  const testFn = useServerFn(sendTestWebhook);
  const retryFn = useServerFn(retryWebhookDelivery);
  const delivFn = useServerFn(listWebhookDeliveries);

  const q = useQuery({
    queryKey: ["webhooks", orgId],
    queryFn: () => listFn({ data: { organization_id: orgId! } }),
    enabled: !!orgId,
  });

  const deliveriesQ = useQuery({
    queryKey: ["webhook-deliveries", orgId, selected],
    queryFn: () => delivFn({ data: { organization_id: orgId!, endpoint_id: selected ?? undefined, limit: 100 } }),
    enabled: !!orgId,
    refetchInterval: 8000,
  });

  const endpoints = q.data?.endpoints ?? [];
  const subsByEp = useMemo(() => {
    const m: Record<string, string[]> = {};
    for (const s of q.data?.subscriptions ?? []) {
      (m[s.endpoint_id] ??= []).push(s.event_type);
    }
    return m;
  }, [q.data]);
  const secretsByEp = useMemo(() => {
    const m: Record<string, any[]> = {};
    for (const s of q.data?.secrets ?? []) (m[s.endpoint_id] ??= []).push(s);
    return m;
  }, [q.data]);

  const invalidate = () => qc.invalidateQueries({ queryKey: ["webhooks", orgId] });

  return (
    <AppShell
      title="Webhooks"
      subtitle="Sign and deliver events from OpsPilot to your systems."
      actions={
        <Button size="sm" onClick={() => setCreating(true)}>
          <Plus className="h-3.5 w-3.5 mr-1.5" /> New endpoint
        </Button>
      }
    >
      <div className="p-6 max-w-[1600px] grid gap-6 lg:grid-cols-[380px_1fr]">
        <div className="space-y-3">
          {q.isLoading && <div className="rounded-xl border border-border p-6 text-sm text-muted-foreground">Loading…</div>}
          {!q.isLoading && endpoints.length === 0 && (
            <EmptyState icon={Webhook} title="No webhook endpoints" body="Create your first endpoint to start receiving signed events." action={<Button size="sm" onClick={() => setCreating(true)}><Plus className="h-3.5 w-3.5 mr-1.5" />New endpoint</Button>} />
          )}
          {endpoints.map((ep: any) => {
            const isSel = selected === ep.id;
            const health = ep.health_state as string;
            return (
              <button
                key={ep.id}
                onClick={() => setSelected(ep.id)}
                className={`w-full text-left rounded-xl border p-4 transition ${isSel ? "border-primary bg-accent/40" : "border-border bg-surface hover:border-muted-foreground/30"}`}
              >
                <div className="flex items-start gap-3">
                  <div className="h-9 w-9 rounded-lg bg-accent flex items-center justify-center shrink-0">
                    <Webhook className="h-4 w-4 text-muted-foreground" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <div className="text-sm font-medium truncate">{ep.name}</div>
                      <StatusPill status={ep.status} />
                      <HealthPill state={health} />
                    </div>
                    <div className="text-xs text-muted-foreground truncate mt-0.5">{ep.url}</div>
                    <div className="text-[11px] text-muted-foreground mt-2">
                      {(subsByEp[ep.id] ?? []).length} events · {ep.consecutive_failures} recent failures
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <div>
          {selected ? (
            <EndpointDetail
              key={selected}
              endpoint={endpoints.find((e: any) => e.id === selected)}
              subscriptions={subsByEp[selected] ?? []}
              secrets={secretsByEp[selected] ?? []}
              deliveries={(deliveriesQ.data?.deliveries ?? []) as any[]}
              onUpdate={async (patch) => {
                await updateFn({ data: { organization_id: orgId!, endpoint_id: selected, ...patch } });
                toast.success("Endpoint updated"); invalidate();
              }}
              onDelete={async () => {
                if (!confirm("Delete this endpoint? Delivery history will be removed.")) return;
                await deleteFn({ data: { organization_id: orgId!, endpoint_id: selected } });
                toast.success("Endpoint deleted"); setSelected(null); invalidate();
              }}
              onRotate={async () => {
                const res = await rotateFn({ data: { organization_id: orgId!, endpoint_id: selected, grace_seconds: 3600 } });
                setSecretModal({ endpoint_id: selected, secret: res.secret });
                invalidate();
              }}
              onSubs={async (events) => {
                await subsFn({ data: { organization_id: orgId!, endpoint_id: selected, event_types: events } });
                toast.success("Subscriptions updated"); invalidate();
              }}
              onTest={async () => {
                await testFn({ data: { organization_id: orgId!, endpoint_id: selected } });
                toast.success("Test event sent");
                qc.invalidateQueries({ queryKey: ["webhook-deliveries", orgId, selected] });
              }}
              onRetry={async (deliveryId) => {
                await retryFn({ data: { organization_id: orgId!, delivery_id: deliveryId } });
                toast.success("Retry scheduled");
                qc.invalidateQueries({ queryKey: ["webhook-deliveries", orgId, selected] });
              }}
            />
          ) : (
            <div className="rounded-xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
              Select an endpoint to view deliveries, secrets, and event subscriptions.
            </div>
          )}
        </div>
      </div>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader><DialogTitle>Create webhook endpoint</DialogTitle></DialogHeader>
          <CreateForm
            onSubmit={async (v) => {
              try {
                const res = await createFn({ data: { organization_id: orgId!, ...v } });
                setCreating(false);
                setSecretModal({ endpoint_id: res.endpoint_id, secret: res.secret });
                setSelected(res.endpoint_id);
                invalidate();
              } catch (e: any) {
                toast.error(e?.message ?? "Failed to create");
              }
            }}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={!!secretModal} onOpenChange={(o) => !o && setSecretModal(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Your signing secret</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Copy this secret now. For security, it will not be shown again. Use it to verify HMAC signatures on the <code>x-opspilot-signature</code> header.
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-xs bg-accent rounded px-2 py-2 break-all">{secretModal?.secret}</code>
              <Button size="sm" variant="outline" onClick={() => { navigator.clipboard.writeText(secretModal!.secret); toast.success("Copied"); }}><Copy className="h-3.5 w-3.5" /></Button>
            </div>
          </div>
          <DialogFooter><Button onClick={() => setSecretModal(null)}>I've saved it</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}

function StatusPill({ status }: { status: string }) {
  const cls =
    status === "active" ? "bg-success/15 text-success" :
    status === "paused" ? "bg-warning/15 text-warning" :
    "bg-muted text-muted-foreground";
  return <span className={`text-[10px] px-1.5 py-0.5 rounded ${cls}`}>{status}</span>;
}
function HealthPill({ state }: { state: string }) {
  const cls =
    state === "healthy" ? "bg-success/15 text-success" :
    state === "degraded" ? "bg-warning/15 text-warning" :
    state === "failing" ? "bg-destructive/15 text-destructive" :
    "bg-muted text-muted-foreground";
  return <span className={`text-[10px] px-1.5 py-0.5 rounded ${cls}`}>{state}</span>;
}

function CreateForm({ onSubmit }: { onSubmit: (v: { name: string; url: string; description?: string; event_types: string[] }) => Promise<void> }) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [desc, setDesc] = useState("");
  const [events, setEvents] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const toggle = (t: string) => {
    const n = new Set(events);
    n.has(t) ? n.delete(t) : n.add(t);
    setEvents(n);
  };
  return (
    <div className="space-y-3">
      <div><Label>Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Production listener" /></div>
      <div><Label>Endpoint URL</Label><Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://your-app.com/webhooks/opspilot" /></div>
      <div><Label>Description</Label><Textarea value={desc} onChange={(e) => setDesc(e.target.value)} rows={2} /></div>
      <div>
        <Label>Event subscriptions</Label>
        <div className="mt-2 grid grid-cols-2 gap-1 max-h-56 overflow-y-auto border border-border rounded-md p-2">
          {EVENT_CATALOG.map((t) => (
            <label key={t} className="flex items-center gap-2 text-xs cursor-pointer px-1 py-0.5 rounded hover:bg-accent">
              <input type="checkbox" checked={events.has(t)} onChange={() => toggle(t)} />
              <span className="truncate">{t}</span>
            </label>
          ))}
        </div>
      </div>
      <DialogFooter>
        <Button
          disabled={busy || !name || !url || events.size === 0}
          onClick={async () => {
            setBusy(true);
            try { await onSubmit({ name, url, description: desc || undefined, event_types: [...events] }); }
            finally { setBusy(false); }
          }}
        >
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />}
          Create & reveal secret
        </Button>
      </DialogFooter>
    </div>
  );
}

function EndpointDetail(props: {
  endpoint: any;
  subscriptions: string[];
  secrets: any[];
  deliveries: any[];
  onUpdate: (patch: Partial<{ name: string; url: string; description: string; status: "active" | "paused" | "disabled" }>) => Promise<void>;
  onDelete: () => Promise<void>;
  onRotate: () => Promise<void>;
  onSubs: (events: string[]) => Promise<void>;
  onTest: () => Promise<void>;
  onRetry: (id: string) => Promise<void>;
}) {
  const { endpoint, subscriptions, secrets, deliveries } = props;
  const [subs, setSubs] = useState<Set<string>>(new Set(subscriptions));
  const active = secrets.find((s) => s.is_active);

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border bg-surface p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">{endpoint.name}</h2>
            <div className="text-xs text-muted-foreground mt-0.5">{endpoint.url}</div>
            {endpoint.description && <div className="text-xs text-muted-foreground mt-2">{endpoint.description}</div>}
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={props.onTest}><Send className="h-3.5 w-3.5 mr-1.5" />Test</Button>
            <Button size="sm" variant={endpoint.status === "active" ? "outline" : "default"} onClick={() => props.onUpdate({ status: endpoint.status === "active" ? "paused" : "active" })}>
              {endpoint.status === "active" ? "Pause" : "Activate"}
            </Button>
            <Button size="sm" variant="ghost" className="text-destructive" onClick={props.onDelete}><Trash2 className="h-3.5 w-3.5" /></Button>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-3 text-xs">
          <Stat label="Status" value={endpoint.status} />
          <Stat label="Health" value={endpoint.health_state} />
          <Stat label="Consecutive failures" value={String(endpoint.consecutive_failures)} />
          <Stat label="Last success" value={endpoint.last_success_at ? relativeTime(endpoint.last_success_at) : "—"} />
          <Stat label="Last failure" value={endpoint.last_failure_at ? relativeTime(endpoint.last_failure_at) : "—"} />
          <Stat label="Last error" value={endpoint.last_error ?? "—"} />
        </div>
      </div>

      <div className="rounded-xl border border-border bg-surface p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="text-sm font-semibold flex items-center gap-2"><KeyRound className="h-4 w-4" />Signing secret</div>
          <Button size="sm" variant="outline" onClick={props.onRotate}><RefreshCw className="h-3.5 w-3.5 mr-1.5" />Rotate</Button>
        </div>
        {active ? (
          <div className="text-xs text-muted-foreground">
            Active secret ending <code className="bg-accent px-1 py-0.5 rounded">…{active.last4}</code>, created {relativeTime(active.created_at)}. Plaintext shown only at creation/rotation.
          </div>
        ) : (
          <div className="text-xs text-destructive">No active signing secret. Rotate to generate one.</div>
        )}
        {secrets.filter((s: any) => !s.is_active).length > 0 && (
          <div className="mt-3 text-[11px] text-muted-foreground">
            Prior secrets: {secrets.filter((s: any) => !s.is_active).map((s: any) => `…${s.last4}`).join(", ")}
          </div>
        )}
      </div>

      <div className="rounded-xl border border-border bg-surface p-5">
        <div className="text-sm font-semibold mb-3">Event subscriptions</div>
        <div className="grid grid-cols-2 gap-1 max-h-64 overflow-y-auto border border-border rounded-md p-2">
          {EVENT_CATALOG.map((t) => {
            const on = subs.has(t);
            return (
              <label key={t} className="flex items-center gap-2 text-xs cursor-pointer px-1 py-0.5 rounded hover:bg-accent">
                <input type="checkbox" checked={on} onChange={() => {
                  const n = new Set(subs);
                  n.has(t) ? n.delete(t) : n.add(t);
                  setSubs(n);
                }} />
                <span className="truncate">{t}</span>
              </label>
            );
          })}
        </div>
        <div className="mt-3 flex justify-end">
          <Button size="sm" onClick={() => props.onSubs([...subs])}>Save subscriptions</Button>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-surface p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="text-sm font-semibold">Recent deliveries</div>
          <Badge variant="outline" className="text-[10px]">Auto-refresh 8s</Badge>
        </div>
        {deliveries.length === 0 ? (
          <div className="text-xs text-muted-foreground py-6 text-center">No deliveries yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-muted-foreground border-b border-border">
                  <th className="py-2 pr-3">Event</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">HTTP</th>
                  <th className="py-2 pr-3">Attempt</th>
                  <th className="py-2 pr-3">When</th>
                  <th className="py-2 pr-3">Next</th>
                  <th className="py-2 pr-3">Error / Response</th>
                  <th className="py-2 pr-3"></th>
                </tr>
              </thead>
              <tbody>
                {deliveries.map((d) => (
                  <tr key={d.id} className="border-b border-border/60">
                    <td className="py-2 pr-3 font-mono">{d.event_type}{d.is_test && <span className="ml-1 text-[9px] uppercase text-muted-foreground">test</span>}</td>
                    <td className="py-2 pr-3"><DelStatus s={d.status} /></td>
                    <td className="py-2 pr-3">{d.last_http_status ?? "—"}</td>
                    <td className="py-2 pr-3">{d.attempt_count}/{d.max_attempts}</td>
                    <td className="py-2 pr-3 text-muted-foreground">{relativeTime(d.created_at)}</td>
                    <td className="py-2 pr-3 text-muted-foreground">{d.status === "pending" || d.status === "failed" ? relativeTime(d.next_attempt_at) : "—"}</td>
                    <td className="py-2 pr-3 max-w-[240px] truncate text-muted-foreground" title={d.last_error ?? d.last_response_excerpt ?? ""}>{d.last_error ?? d.last_response_excerpt ?? "—"}</td>
                    <td className="py-2 pr-3">
                      {(d.status === "failed" || d.status === "dead") && (
                        <Button size="sm" variant="ghost" onClick={() => props.onRetry(d.id)}><RefreshCw className="h-3 w-3" /></Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md bg-accent/40 px-3 py-2">
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="text-xs mt-0.5 truncate" title={value}>{value}</div>
    </div>
  );
}
function DelStatus({ s }: { s: string }) {
  const cls =
    s === "succeeded" ? "bg-success/15 text-success" :
    s === "pending" || s === "in_progress" ? "bg-muted text-muted-foreground" :
    s === "failed" ? "bg-warning/15 text-warning" :
    "bg-destructive/15 text-destructive";
  return <span className={`text-[10px] px-1.5 py-0.5 rounded ${cls}`}>{s}</span>;
}
