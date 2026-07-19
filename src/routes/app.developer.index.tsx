import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useCurrentOrg } from "@/lib/auth";
import { developerOverview } from "@/lib/developer/overview.functions";
import { LoadingPanel } from "@/components/app-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { KeyRound, Webhook, Activity, AlertTriangle, ArrowUpRight, Sparkles, Workflow, FileText } from "lucide-react";
import { relativeTime } from "@/lib/format";

export const Route = createFileRoute("/app/developer/")({
  component: DeveloperOverview,
});

function DeveloperOverview() {
  const { orgId } = useCurrentOrg();
  const fetchFn = useServerFn(developerOverview);
  const { data, isLoading } = useQuery({
    queryKey: ["developer-overview", orgId],
    enabled: !!orgId,
    queryFn: () => fetchFn({ data: { organization_id: orgId! } }),
  });

  if (!orgId || isLoading || !data) return <LoadingPanel />;

  const failing = data.webhooks.failing_count;
  const healthy = data.webhooks.healthy_count;

  return (
    <div className="p-8 space-y-8 max-w-5xl">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Developer</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Build on OpsPilot with scoped API keys, signed webhooks, and n8n orchestration.
        </p>
      </header>

      <section className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <StatCard icon={KeyRound}  label="Active API Keys"       value={data.keys.active_count} to="/app/developer/api-keys" />
        <StatCard icon={Activity}  label="API requests (24h)"    value={data.api.requests_last_24h} />
        <StatCard icon={Sparkles}  label="AI invocations (7d)"   value={data.api.ai_invocations_last_7d} />
        <StatCard icon={Webhook}   label="Webhook endpoints"     value={data.webhooks.endpoints.length}
                  hint={failing > 0 ? `${failing} failing` : healthy > 0 ? `${healthy} healthy` : undefined}
                  hintTone={failing > 0 ? "danger" : "positive"}
                  to="/app/developer/webhooks" />
      </section>

      <section className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <QuickCard to="/app/developer/api-keys" icon={KeyRound} title="Manage API keys"
          body="Create scoped, revocable keys. Secrets are shown once at creation." />
        <QuickCard to="/app/developer/webhooks" icon={Webhook} title="Configure webhooks"
          body="Signed outbound events with retries, health checks, and delivery history." />
        <QuickCard to="/app/developer/n8n" icon={Workflow} title="Connect n8n"
          body="Bridge OpsPilot to 400+ tools using signed webhooks and the External API." />
        <QuickCard to="/app/developer/docs" icon={FileText} title="Read the API docs"
          body="Endpoints, scopes, pagination, idempotency, and OpenAPI spec." />
        <QuickCard to="/app/developer/deliveries" icon={Send} title="Inspect deliveries"
          body="Replay failed deliveries and inspect response excerpts." />
      </section>

      {data.webhooks.recent_failures.length > 0 && (
        <Card className="border-destructive/40">
          <CardHeader className="flex flex-row items-center gap-2 space-y-0">
            <AlertTriangle className="h-4 w-4 text-destructive" />
            <CardTitle className="text-sm">Recent webhook failures</CardTitle>
            <Link to="/app/developer/deliveries" className="ml-auto text-xs text-primary hover:underline">View all →</Link>
          </CardHeader>
          <CardContent className="text-sm">
            <ul className="divide-y divide-border">
              {data.webhooks.recent_failures.slice(0, 5).map((f) => (
                <li key={f.id} className="py-2 flex items-center gap-3">
                  <Badge variant="outline" className="border-destructive/40 text-destructive uppercase tracking-wide text-[10px]">{f.status}</Badge>
                  <span className="font-mono text-xs">{f.event_type}</span>
                  {f.last_http_status && <span className="text-xs text-muted-foreground">HTTP {f.last_http_status}</span>}
                  <span className="ml-auto text-xs text-muted-foreground">{relativeTime(f.created_at)}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {data.keys.recent.length > 0 && (
        <Card>
          <CardHeader className="flex flex-row items-center space-y-0">
            <CardTitle className="text-sm">Recently used API keys</CardTitle>
            <Link to="/app/developer/api-keys" className="ml-auto text-xs text-primary hover:underline">Manage →</Link>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-border text-sm">
              {data.keys.recent.map((k) => (
                <li key={k.id} className="py-2 flex items-center gap-3">
                  <KeyRound className="h-3.5 w-3.5 text-muted-foreground" />
                  <span className="font-medium">{k.name}</span>
                  <span className="ml-auto text-xs text-muted-foreground">
                    {k.last_used_at ? `Used ${relativeTime(k.last_used_at)}` : "Never used"}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function StatCard({ icon: Icon, label, value, hint, hintTone, to }: {
  icon: any; label: string; value: number; hint?: string;
  hintTone?: "positive" | "danger"; to?: string;
}) {
  const inner = (
    <Card className="hover:border-primary/40 transition-colors">
      <CardContent className="p-4">
        <div className="flex items-center gap-2 text-muted-foreground text-xs">
          <Icon className="h-3.5 w-3.5" /> <span>{label}</span>
          {to && <ArrowUpRight className="h-3 w-3 ml-auto" />}
        </div>
        <div className="mt-2 text-2xl font-semibold tabular-nums">{value.toLocaleString()}</div>
        {hint && (
          <div className={`text-[11px] mt-1 ${hintTone === "danger" ? "text-destructive" : "text-emerald-500"}`}>{hint}</div>
        )}
      </CardContent>
    </Card>
  );
  return to ? <Link to={to}>{inner}</Link> : inner;
}

function QuickCard({ to, icon: Icon, title, body }: { to: string; icon: any; title: string; body: string }) {
  return (
    <Link to={to} className="group">
      <Card className="h-full hover:border-primary/40 transition-colors">
        <CardContent className="p-4">
          <div className="flex items-center gap-2">
            <Icon className="h-4 w-4 text-primary" />
            <div className="text-sm font-medium">{title}</div>
            <ArrowUpRight className="h-3.5 w-3.5 ml-auto opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
          <p className="text-xs text-muted-foreground mt-1.5">{body}</p>
        </CardContent>
      </Card>
    </Link>
  );
}

// Local re-import to avoid ordering issues with lucide named imports above.
import { Send } from "lucide-react";
