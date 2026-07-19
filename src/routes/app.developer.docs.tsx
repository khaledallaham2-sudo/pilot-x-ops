import { createFileRoute } from "@tanstack/react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { API_SCOPES, RESTRICTED_SCOPES } from "@/lib/api-keys/scopes";
import { Button } from "@/components/ui/button";
import { ExternalLink, Copy } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/app/developer/docs")({
  head: () => ({ meta: [{ title: "API Documentation · Developer · OpsPilot" }, { name: "robots", content: "noindex" }] }),
  component: DocsPage,
});

const BASE_URL = "https://pilot-x-ops.lovable.app/api/v1";

const RESOURCES = [
  { name: "Customers",     scopes: ["customers:read", "customers:write"], endpoints: [
    ["GET",    "/customers",              "List customers (cursor pagination)"],
    ["POST",   "/customers",              "Create a customer"],
    ["GET",    "/customers/:id",          "Retrieve one"],
    ["PATCH",  "/customers/:id",          "Update"],
    ["DELETE", "/customers/:id",          "Delete"],
  ]},
  { name: "Companies",     scopes: ["companies:read", "companies:write"], endpoints: [
    ["GET",    "/companies",              "List"],
    ["POST",   "/companies",              "Create"],
    ["GET",    "/companies/:id",          "Retrieve"],
    ["PATCH",  "/companies/:id",          "Update"],
  ]},
  { name: "Conversations", scopes: ["conversations:read", "conversations:write", "messages:read", "messages:write"], endpoints: [
    ["GET",    "/conversations",                       "List"],
    ["GET",    "/conversations/:id",                   "Retrieve"],
    ["PATCH",  "/conversations/:id",                   "Assign / close / update"],
    ["GET",    "/conversations/:id/messages",          "List messages"],
    ["POST",   "/conversations/:id/messages",          "Post a system message (kind=system only)"],
    ["POST",   "/conversations/:id/notes",             "Add an internal note"],
  ]},
  { name: "Tickets",       scopes: ["tickets:read", "tickets:write"], endpoints: [
    ["GET",    "/tickets",                "List"],
    ["POST",   "/tickets",                "Create"],
    ["PATCH",  "/tickets/:id",            "Update / resolve"],
  ]},
  { name: "Tasks",         scopes: ["tasks:read", "tasks:write"], endpoints: [
    ["GET",    "/tasks",                  "List"],
    ["POST",   "/tasks",                  "Create"],
    ["PATCH",  "/tasks/:id",              "Update"],
  ]},
  { name: "Tags",          scopes: ["tags:read", "tags:write"], endpoints: [
    ["GET",    "/tags",                   "List"],
    ["POST",   "/tags/attach",            "Attach a tag to an entity"],
    ["POST",   "/tags/detach",            "Detach a tag"],
  ]},
  { name: "AI",            scopes: ["ai:invoke", "agents:read"], endpoints: [
    ["POST",   "/ai/agents/:id/invoke",   "Generate a grounded reply for a message"],
  ]},
] as const;

function DocsPage() {
  return (
    <div className="p-8 max-w-4xl space-y-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">API Documentation</h1>
        <p className="text-sm text-muted-foreground mt-1">
          A versioned REST API for OpsPilot. All requests must include an API key issued from{" "}
          <a href="/app/developer/api-keys" className="text-primary hover:underline">API Keys</a>.
        </p>
      </header>

      <Section title="Base URL">
        <CodeBlock text={BASE_URL} />
      </Section>

      <Section title="Authentication">
        <p className="text-sm text-muted-foreground">
          Send your key as a bearer token. The key is tied to a single organization; the request always executes in that organization's scope.
        </p>
        <CodeBlock text={`Authorization: Bearer opk_live_...\nContent-Type: application/json`} />
        <p className="text-xs text-muted-foreground">
          Keys are shown once at creation. If lost, revoke and issue a new one. Failed authentications are rate-limited per key.
        </p>
      </Section>

      <Section title="Idempotency">
        <p className="text-sm text-muted-foreground">
          For any POST/PATCH/DELETE, add <code className="text-xs bg-muted px-1 py-0.5 rounded">Idempotency-Key</code> (any client-generated string, ≤ 255 chars). Retrying the same key within 24 hours returns the original response instead of creating a duplicate resource. Concurrent duplicates receive <code className="text-xs bg-muted px-1 py-0.5 rounded">409 in_flight</code>.
        </p>
      </Section>

      <Section title="Pagination">
        <p className="text-sm text-muted-foreground">
          List endpoints use cursor pagination. Pass <code className="text-xs bg-muted px-1 py-0.5 rounded">?cursor=…&amp;limit=50</code>; the response envelope includes <code className="text-xs bg-muted px-1 py-0.5 rounded">next_cursor</code> when more results are available. Maximum <code className="text-xs bg-muted px-1 py-0.5 rounded">limit</code> is 100.
        </p>
      </Section>

      <Section title="Rate Limits">
        <p className="text-sm text-muted-foreground">Per API key, per 60-second sliding window:</p>
        <ul className="text-sm text-muted-foreground list-disc ml-5 space-y-1">
          <li>Read requests: 300 / min</li>
          <li>Write requests: 120 / min</li>
          <li>AI invocations: 20 / min (fails closed on limiter outage)</li>
        </ul>
        <p className="text-xs text-muted-foreground">Rate-limit headers are returned on every response: <code>X-RateLimit-Limit</code>, <code>X-RateLimit-Remaining</code>, <code>X-RateLimit-Reset</code>.</p>
      </Section>

      <Section title="Errors">
        <p className="text-sm text-muted-foreground">Errors always return a JSON envelope:</p>
        <CodeBlock text={`{
  "error": {
    "code": "not_found",
    "message": "Customer not found",
    "request_id": "req_01H…"
  }
}`} />
      </Section>

      <Section title="Scopes">
        <div className="text-xs text-muted-foreground">
          Every key carries a fixed scope set. Restricted scopes ({RESTRICTED_SCOPES.join(", ")}) require owner or admin to grant.
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 mt-2">
          {API_SCOPES.map((s) => (
            <div key={s.id} className="flex items-start gap-2 p-2 rounded border border-border">
              <code className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-muted">{s.id}</code>
              {RESTRICTED_SCOPES.includes(s.id as any) && <Badge variant="outline" className="text-[9px] border-amber-500/40 text-amber-500">restricted</Badge>}
              <span className="text-xs text-muted-foreground">{s.desc}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Resources">
        <div className="space-y-5">
          {RESOURCES.map((r) => (
            <Card key={r.name}>
              <CardHeader className="pb-2 flex-row items-center gap-2 space-y-0">
                <CardTitle className="text-sm">{r.name}</CardTitle>
                <div className="flex gap-1 flex-wrap">
                  {r.scopes.map((s) => <Badge key={s} variant="outline" className="text-[10px] font-mono">{s}</Badge>)}
                </div>
              </CardHeader>
              <CardContent className="p-0">
                <table className="w-full text-sm">
                  <tbody>
                    {r.endpoints.map(([method, path, desc]) => (
                      <tr key={`${method}${path}`} className="border-t border-border/60">
                        <td className="px-4 py-1.5 w-16"><Badge variant="outline" className={methodTone(method)}>{method}</Badge></td>
                        <td className="px-4 py-1.5 font-mono text-xs">{path}</td>
                        <td className="px-4 py-1.5 text-xs text-muted-foreground">{desc}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          ))}
        </div>
      </Section>

      <Section title="Example: create a customer">
        <CodeBlock text={`curl -X POST ${BASE_URL}/customers \\
  -H "Authorization: Bearer $OPSPILOT_API_KEY" \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: onboarding-\${USER_ID}" \\
  -d '{
    "email": "ada@example.com",
    "name":  "Ada Lovelace"
  }'`} />
      </Section>

      <Section title="OpenAPI">
        <p className="text-sm text-muted-foreground">A static OpenAPI 3.1 document is available at:</p>
        <div className="flex items-center gap-2">
          <CodeBlock text={`${BASE_URL.replace("/api/v1", "")}/openapi.json`} />
          <Button asChild size="sm" variant="outline">
            <a href="/openapi.json" target="_blank" rel="noreferrer"><ExternalLink className="h-3.5 w-3.5 mr-1.5" />Open</a>
          </Button>
        </div>
      </Section>
    </div>
  );
}

function methodTone(m: string) {
  switch (m) {
    case "GET":    return "text-emerald-500 border-emerald-500/30";
    case "POST":   return "text-primary border-primary/30";
    case "PATCH":  return "text-amber-500 border-amber-500/30";
    case "DELETE": return "text-destructive border-destructive/30";
    default:       return "";
  }
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold tracking-tight text-foreground/90">{title}</h2>
      {children}
    </section>
  );
}

function CodeBlock({ text }: { text: string }) {
  return (
    <div className="relative group">
      <pre className="text-[12px] font-mono p-3 rounded-md bg-muted overflow-x-auto">{text}</pre>
      <Button
        size="icon" variant="ghost"
        className="absolute top-2 right-2 h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity"
        onClick={async () => { await navigator.clipboard.writeText(text); toast.success("Copied"); }}
      ><Copy className="h-3 w-3" /></Button>
    </div>
  );
}
