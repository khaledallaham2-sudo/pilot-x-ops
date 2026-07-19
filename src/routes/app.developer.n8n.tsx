import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Copy, ExternalLink, Workflow, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { N8N_RECIPES } from "@/lib/developer/n8n-recipes";

export const Route = createFileRoute("/app/developer/n8n")({
  head: () => ({ meta: [{ title: "n8n Integration · Developer · OpsPilot" }, { name: "robots", content: "noindex" }] }),
  component: N8nPage,
});

const WEBHOOK_URL_PLACEHOLDER = "https://your-n8n.example.com/webhook/opspilot-events";

function N8nPage() {
  const [n8nUrl, setN8nUrl] = useState("");
  const isValid = /^https:\/\//.test(n8nUrl.trim());

  return (
    <div className="p-8 max-w-4xl space-y-8">
      <header className="flex items-center gap-3">
        <Workflow className="h-6 w-6 text-primary" />
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">n8n Integration</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Orchestrate OpsPilot events into 400+ tools. n8n is the recommended bridge for Slack, Google Sheets, CRMs, and Shopify.
          </p>
        </div>
      </header>

      <Card>
        <CardHeader><CardTitle className="text-sm">How it works</CardTitle></CardHeader>
        <CardContent className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
          <Step n={1} title="Deploy or open n8n"
            body="Use n8n Cloud or a self-hosted instance. You need a Webhook node URL you can paste back here." />
          <Step n={2} title="Add a Webhook trigger"
            body="In n8n, add a Webhook node (HTTP method: POST). Copy the production URL." />
          <Step n={3} title="Register the endpoint in OpsPilot"
            body="Paste that URL into a new OpsPilot webhook endpoint and subscribe to the events your workflow needs." />
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-sm">Wizard: register your n8n webhook</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <label className="text-xs text-muted-foreground">n8n Webhook URL</label>
          <Input value={n8nUrl} onChange={(e) => setN8nUrl(e.target.value)} placeholder={WEBHOOK_URL_PLACEHOLDER} />
          <p className="text-xs text-muted-foreground">
            OpsPilot only calls HTTPS URLs, blocks private IP ranges (SSRF protection), and signs every request with HMAC-SHA256.
            Merely saving a URL here does not connect anything — continue to Webhooks to create the endpoint and subscribe to events.
          </p>
          <div className="flex gap-2">
            <Button asChild disabled={!isValid}>
              <Link to="/app/developer/webhooks">
                {isValid ? "Continue to Webhooks →" : "Enter an HTTPS URL to continue"}
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/app/developer/api-keys">Create an API key</Link>
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-sm">Signature verification (in your n8n Function node)</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">
            OpsPilot sends <code>x-opspilot-signature</code>, <code>x-opspilot-timestamp</code>, and <code>x-opspilot-delivery-id</code> on every request.
            Verify the HMAC before trusting the payload. Reject deliveries older than 5 minutes to prevent replay.
          </p>
          <CodeBlock text={VERIFY_SNIPPET} />
        </CardContent>
      </Card>

      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold tracking-tight">Recipe library</h2>
          <span className="text-xs text-muted-foreground">{N8N_RECIPES.length} workflows</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {N8N_RECIPES.map((r) => (
            <Card key={r.id}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">{r.title}</CardTitle>
                <p className="text-xs text-muted-foreground">{r.summary}</p>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Trigger events</div>
                  <div className="flex flex-wrap gap-1 mt-1">
                    {r.trigger.event_types.map(e => <Badge key={e} variant="outline" className="text-[10px] font-mono">{e}</Badge>)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Recommended API scopes</div>
                  <div className="flex flex-wrap gap-1 mt-1">
                    {r.suggested_scopes.length === 0
                      ? <span className="text-muted-foreground">None — webhook payload is enough</span>
                      : r.suggested_scopes.map(s => <Badge key={s} variant="outline" className="text-[10px] font-mono">{s}</Badge>)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Actions</div>
                  <ul className="mt-1 space-y-0.5 text-muted-foreground">
                    {r.actions.map((a, i) => (
                      <li key={i} className="flex items-start gap-1.5"><CheckCircle2 className="h-3 w-3 mt-0.5 text-primary" /> {a}</li>
                    ))}
                  </ul>
                </div>
                {r.notes && <p className="text-[11px] text-muted-foreground italic">{r.notes}</p>}
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <div className="text-xs text-muted-foreground flex items-center gap-1.5">
        <ExternalLink className="h-3 w-3" />
        <a href="https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook/" target="_blank" rel="noreferrer" className="hover:underline">
          n8n Webhook node reference
        </a>
      </div>
    </div>
  );
}

const VERIFY_SNIPPET = `// n8n Function node (Node.js)
const crypto = require('crypto');
const secret = $env['OPSPILOT_WEBHOOK_SECRET'];        // set in n8n credentials
const raw       = JSON.stringify($json.body);          // raw request body
const sigHeader = $json.headers['x-opspilot-signature'];
const ts        = $json.headers['x-opspilot-timestamp'];

// Reject replays older than 5 minutes.
if (!ts || Math.abs(Date.now()/1000 - Number(ts)) > 300) {
  throw new Error('stale delivery');
}

const parts    = Object.fromEntries(sigHeader.split(',').map(p => p.split('=')));
const expected = crypto.createHmac('sha256', secret)
                       .update(\`\${ts}.\${raw}\`)
                       .digest('hex');

if (!crypto.timingSafeEqual(Buffer.from(parts.v1, 'hex'), Buffer.from(expected, 'hex'))) {
  throw new Error('invalid signature');
}

return items;`;

function Step({ n, title, body }: { n: number; title: string; body: string }) {
  return (
    <div>
      <div className="flex items-center gap-2 text-xs">
        <span className="h-5 w-5 rounded-full bg-primary/15 text-primary flex items-center justify-center font-semibold">{n}</span>
        <span className="font-medium">{title}</span>
      </div>
      <p className="text-xs text-muted-foreground mt-1.5">{body}</p>
    </div>
  );
}

function CodeBlock({ text }: { text: string }) {
  return (
    <div className="relative group">
      <pre className="text-[12px] font-mono p-3 rounded-md bg-muted overflow-x-auto max-h-96">{text}</pre>
      <Button
        size="icon" variant="ghost"
        className="absolute top-2 right-2 h-6 w-6 opacity-0 group-hover:opacity-100 transition-opacity"
        onClick={async () => { await navigator.clipboard.writeText(text); toast.success("Copied"); }}
      ><Copy className="h-3 w-3" /></Button>
    </div>
  );
}
