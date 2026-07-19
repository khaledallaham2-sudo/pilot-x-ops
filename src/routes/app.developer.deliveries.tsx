import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useCurrentOrg } from "@/lib/auth";
import { listWebhookDeliveries, listWebhookEndpoints, retryWebhookDelivery } from "@/lib/webhooks/webhooks.functions";
import { LoadingPanel } from "@/components/app-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { relativeTime } from "@/lib/format";
import { RefreshCw, Search } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/app/developer/deliveries")({
  head: () => ({ meta: [{ title: "Delivery Log · Developer · OpsPilot" }, { name: "robots", content: "noindex" }] }),
  component: DeliveriesPage,
});

const STATUS_TONE: Record<string, string> = {
  delivered: "bg-emerald-500/10 text-emerald-500 border-emerald-500/30",
  pending: "bg-amber-500/10 text-amber-500 border-amber-500/30",
  failed: "bg-destructive/10 text-destructive border-destructive/40",
  dead: "bg-destructive/20 text-destructive border-destructive/50",
};

function DeliveriesPage() {
  const { orgId, membership } = useCurrentOrg();
  const role = membership?.role;
  const canRetry = role === "owner" || role === "admin" || role === "manager";
  const listFn = useServerFn(listWebhookDeliveries);
  const endpointsFn = useServerFn(listWebhookEndpoints);
  const retryFn = useServerFn(retryWebhookDelivery);
  const qc = useQueryClient();

  const [endpointId, setEndpointId] = useState<string>("all");
  const [status, setStatus] = useState<string>("all");
  const [q, setQ] = useState("");
  const [inspect, setInspect] = useState<any | null>(null);

  const { data: endpoints } = useQuery({
    queryKey: ["webhook-endpoints", orgId],
    enabled: !!orgId,
    queryFn: () => endpointsFn({ data: { organization_id: orgId! } }),
  });

  const { data, isLoading } = useQuery({
    queryKey: ["webhook-deliveries", orgId, endpointId],
    enabled: !!orgId,
    refetchInterval: 15_000,
    queryFn: () => listFn({ data: { organization_id: orgId!, endpoint_id: endpointId === "all" ? undefined : endpointId, limit: 200 } }),
  });

  const retryMut = useMutation({
    mutationFn: (delivery_id: string) => retryFn({ data: { organization_id: orgId!, delivery_id } }),
    onSuccess: () => { toast.success("Retry queued"); qc.invalidateQueries({ queryKey: ["webhook-deliveries", orgId] }); },
    onError: (e: any) => toast.error(e?.message ?? "Retry failed"),
  });

  const rows = useMemo(() => {
    const list = data?.deliveries ?? [];
    return list.filter((d: any) => {
      if (status !== "all" && d.status !== status) return false;
      if (q && !`${d.event_type}`.toLowerCase().includes(q.toLowerCase())) return false;
      return true;
    });
  }, [data, status, q]);

  if (!orgId || isLoading) return <LoadingPanel />;
  const endpointName = (id: string) =>
    endpoints?.endpoints.find((e: any) => e.id === id)?.name ?? id.slice(0, 8);

  return (
    <div className="p-8 space-y-6 max-w-6xl">
      <header className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Delivery Log</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Every outbound webhook attempt with response codes, timings, and body excerpts. Auto-refreshes every 15s.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => qc.invalidateQueries({ queryKey: ["webhook-deliveries", orgId] })}>
          <RefreshCw className="h-3.5 w-3.5 mr-1.5" /> Refresh
        </Button>
      </header>

      <div className="flex flex-wrap gap-2">
        <Select value={endpointId} onValueChange={setEndpointId}>
          <SelectTrigger className="w-[240px]"><SelectValue placeholder="Endpoint" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All endpoints</SelectItem>
            {endpoints?.endpoints.map((e: any) => (
              <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-[160px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="delivered">Delivered</SelectItem>
            <SelectItem value="pending">Pending</SelectItem>
            <SelectItem value="failed">Failed</SelectItem>
            <SelectItem value="dead">Dead</SelectItem>
          </SelectContent>
        </Select>
        <div className="relative">
          <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by event type…" className="pl-8 w-[260px]" />
        </div>
      </div>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">{rows.length} deliveries</CardTitle></CardHeader>
        <CardContent className="p-0">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground border-b border-border">
              <tr>
                <th className="text-left font-normal px-4 py-2">Status</th>
                <th className="text-left font-normal px-4 py-2">Event</th>
                <th className="text-left font-normal px-4 py-2">Endpoint</th>
                <th className="text-left font-normal px-4 py-2">HTTP</th>
                <th className="text-left font-normal px-4 py-2">Attempt</th>
                <th className="text-left font-normal px-4 py-2">Duration</th>
                <th className="text-left font-normal px-4 py-2">Time</th>
                <th className="px-4 py-2"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((d: any) => (
                <tr key={d.id} className="border-b border-border/60 hover:bg-accent/30">
                  <td className="px-4 py-2">
                    <Badge variant="outline" className={`text-[10px] uppercase tracking-wide ${STATUS_TONE[d.status] ?? ""}`}>{d.status}</Badge>
                  </td>
                  <td className="px-4 py-2 font-mono text-xs">{d.event_type}{d.is_test && <span className="ml-1.5 text-[10px] text-muted-foreground">(test)</span>}</td>
                  <td className="px-4 py-2 text-xs text-muted-foreground">{endpointName(d.endpoint_id)}</td>
                  <td className="px-4 py-2 tabular-nums">{d.last_http_status ?? "—"}</td>
                  <td className="px-4 py-2 tabular-nums">{d.attempt_count}/{d.max_attempts}</td>
                  <td className="px-4 py-2 tabular-nums">{d.last_duration_ms ? `${d.last_duration_ms} ms` : "—"}</td>
                  <td className="px-4 py-2 text-xs text-muted-foreground">{relativeTime(d.created_at)}</td>
                  <td className="px-4 py-2 text-right">
                    <Button size="sm" variant="ghost" onClick={() => setInspect(d)}>Inspect</Button>
                    {canRetry && (d.status === "failed" || d.status === "dead") && (
                      <Button size="sm" variant="outline" className="ml-1" disabled={retryMut.isPending}
                        onClick={() => retryMut.mutate(d.id)}>Retry</Button>
                    )}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr><td colSpan={8} className="px-4 py-10 text-center text-muted-foreground text-sm">No deliveries match these filters.</td></tr>
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Dialog open={!!inspect} onOpenChange={(o) => !o && setInspect(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>Delivery detail</DialogTitle></DialogHeader>
          {inspect && (
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3 text-xs">
                <Field label="Event" value={<span className="font-mono">{inspect.event_type}</span>} />
                <Field label="Status" value={inspect.status} />
                <Field label="HTTP" value={inspect.last_http_status ?? "—"} />
                <Field label="Duration" value={inspect.last_duration_ms ? `${inspect.last_duration_ms} ms` : "—"} />
                <Field label="Attempt" value={`${inspect.attempt_count} / ${inspect.max_attempts}`} />
                <Field label="Next attempt" value={inspect.next_attempt_at ? relativeTime(inspect.next_attempt_at) : "—"} />
                <Field label="Delivered at" value={inspect.delivered_at ? relativeTime(inspect.delivered_at) : "—"} />
                <Field label="Created" value={relativeTime(inspect.created_at)} />
              </div>
              {inspect.last_error && (
                <div>
                  <div className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1">Error</div>
                  <pre className="text-[11px] p-2 rounded bg-muted whitespace-pre-wrap break-words">{inspect.last_error}</pre>
                </div>
              )}
              {inspect.last_response_excerpt && (
                <div>
                  <div className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1">Response excerpt</div>
                  <pre className="text-[11px] p-2 rounded bg-muted whitespace-pre-wrap break-words max-h-64 overflow-auto">{inspect.last_response_excerpt}</pre>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Field({ label, value }: { label: string; value: any }) {
  return (
    <div>
      <div className="text-muted-foreground uppercase tracking-wide">{label}</div>
      <div className="mt-0.5">{value}</div>
    </div>
  );
}
