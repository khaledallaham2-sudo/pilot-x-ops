import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AppShell, LoadingPanel } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { useCurrentOrg } from "@/lib/auth";
import { integrationsStatus } from "@/lib/developer/overview.functions";
import { INTEGRATION_CATALOG, resolveStatus, statusLabel, type IntegrationEntry, type IntegrationStatus } from "@/lib/integrations/catalog";
import { Puzzle, ArrowUpRight, CheckCircle2, AlertTriangle, Clock, Workflow, Sparkles } from "lucide-react";

export const Route = createFileRoute("/app/integrations")({
  head: () => ({ meta: [{ title: "Integrations · OpsPilot" }, { name: "robots", content: "noindex" }] }),
  component: Integrations,
});

function Integrations() {
  const { orgId } = useCurrentOrg();
  const fn = useServerFn(integrationsStatus);
  const { data, isLoading } = useQuery({
    queryKey: ["integrations-status", orgId],
    enabled: !!orgId,
    queryFn: () => fn({ data: { organization_id: orgId! } }),
  });

  const resolved = useMemo(() => {
    if (!data) return [] as Array<IntegrationEntry & { status: IntegrationStatus }>;
    return INTEGRATION_CATALOG.map((entry) => ({
      ...entry,
      status: resolveStatus(entry, {
        hasChannels: entry.id === "email" ? data.email.count > 0
                    : entry.id === "chat" ? data.chat.count > 0
                    : entry.id === "portal" ? data.portal.count > 0 : false,
        hasHealthyChannel: entry.id === "email" ? data.email.healthy
                          : entry.id === "chat" ? data.chat.healthy
                          : entry.id === "portal" ? data.portal.healthy : false,
        hasFailingChannel: entry.id === "email" ? data.email.failing
                          : entry.id === "chat" ? data.chat.failing
                          : entry.id === "portal" ? data.portal.failing : false,
        hasApiKey: data.api_keys.count > 0,
        hasWebhookEndpoint: entry.id === "n8n" ? data.webhooks.n8n_like : data.webhooks.count > 0,
        hasHealthyWebhook: data.webhooks.healthy,
        hasFailingWebhook: data.webhooks.failing,
      }),
    }));
  }, [data]);

  if (!orgId || isLoading || !data) return <AppShell title="Integrations"><LoadingPanel /></AppShell>;

  const cats = Array.from(new Set(resolved.map((i) => i.category)));
  const connected = resolved.filter(i => ["healthy", "configured"].includes(i.status)).length;

  return (
    <AppShell title="Integrations" subtitle={`${connected} connected · ${INTEGRATION_CATALOG.length} available`}
      actions={
        <Button asChild size="sm" variant="outline">
          <Link to="/app/developer"><Sparkles className="h-3.5 w-3.5 mr-1.5" /> Developer hub</Link>
        </Button>
      }>
      <div className="p-6 max-w-[1600px] space-y-8">
        {cats.map((cat) => (
          <section key={cat}>
            <div className="text-xs uppercase tracking-widest text-muted-foreground mb-3">{cat}</div>
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
              {resolved.filter((i) => i.category === cat).map((i) => <IntegrationCard key={i.id} entry={i} />)}
            </div>
          </section>
        ))}

        <Card>
          <CardContent className="p-4 flex items-start gap-3">
            <Workflow className="h-5 w-5 text-primary mt-0.5" />
            <div className="text-sm">
              <div className="font-medium">Need something we don't ship natively?</div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Slack, HubSpot, Salesforce, Shopify, and Stripe all work today through n8n — signed webhooks in, scoped API keys out.
              </p>
              <Button asChild size="sm" variant="outline" className="mt-2">
                <Link to="/app/developer/n8n">Open n8n integration →</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}

function IntegrationCard({ entry }: { entry: IntegrationEntry & { status: IntegrationStatus } }) {
  const s = statusLabel(entry.status);
  const disabled = entry.status === "coming_soon";
  const Icon = disabled ? Clock : entry.status === "failing" ? AlertTriangle
             : ["healthy", "configured"].includes(entry.status) ? CheckCircle2
             : Puzzle;
  const iconTone = entry.status === "failing" ? "text-destructive"
                 : ["healthy", "configured"].includes(entry.status) ? "text-emerald-500"
                 : "text-muted-foreground";
  return (
    <Card className="hover:border-primary/40 transition-colors">
      <CardContent className="p-4 flex items-start gap-3">
        <div className="h-10 w-10 rounded-lg bg-accent flex items-center justify-center shrink-0">
          <Icon className={`h-4 w-4 ${iconTone}`} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="text-sm font-medium">{entry.name}</div>
            <StatusBadge tone={s.tone}>{s.label}</StatusBadge>
            {!entry.native && entry.status !== "coming_soon" && (
              <Badge variant="outline" className="text-[10px]">Via n8n</Badge>
            )}
          </div>
          <div className="text-xs text-muted-foreground mt-1">{entry.description}</div>
          {entry.route && !disabled ? (
            <Button asChild variant="outline" size="sm" className="mt-3 h-7 text-xs">
              <Link to={entry.route}>
                {["healthy", "configured"].includes(entry.status) ? "Configure" : entry.native ? "Set up" : "Open recipes"}
                <ArrowUpRight className="h-3 w-3 ml-1" />
              </Link>
            </Button>
          ) : (
            <Button disabled variant="outline" size="sm" className="mt-3 h-7 text-xs">
              {disabled ? "Coming soon" : "Unavailable"}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function StatusBadge({ tone, children }: { tone: ReturnType<typeof statusLabel>["tone"]; children: React.ReactNode }) {
  const cls =
    tone === "positive" ? "border-emerald-500/30 text-emerald-500 bg-emerald-500/10"
    : tone === "warning" ? "border-amber-500/40 text-amber-500 bg-amber-500/10"
    : tone === "danger"  ? "border-destructive/40 text-destructive bg-destructive/10"
    : tone === "muted"   ? "border-border text-muted-foreground"
    : "border-border text-foreground/70";
  return <span className={`text-[10px] px-1.5 py-0.5 rounded border ${cls}`}>{children}</span>;
}
