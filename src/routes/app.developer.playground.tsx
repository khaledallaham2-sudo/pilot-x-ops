import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Copy, TerminalSquare } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/app/developer/playground")({
  head: () => ({ meta: [{ title: "API Playground · Developer · OpsPilot" }, { name: "robots", content: "noindex" }] }),
  component: PlaygroundPage,
});

// The Playground is BUILD-ONLY. It never sends a request. Live execution
// would require the user to paste an API key into the browser, which we
// deliberately avoid — keys must live in server-side environments.
const RECIPES = [
  {
    id: "list-conversations",
    label: "List conversations",
    method: "GET" as const,
    path: "/conversations?status=open&limit=25",
    body: "",
  },
  {
    id: "create-customer",
    label: "Create customer",
    method: "POST" as const,
    path: "/customers",
    body: JSON.stringify({ email: "ada@example.com", name: "Ada Lovelace" }, null, 2),
  },
  {
    id: "create-ticket",
    label: "Create ticket",
    method: "POST" as const,
    path: "/tickets",
    body: JSON.stringify({ subject: "Login issue", priority: "high", conversation_id: "cnv_…" }, null, 2),
  },
  {
    id: "post-note",
    label: "Post an internal note",
    method: "POST" as const,
    path: "/conversations/cnv_…/notes",
    body: JSON.stringify({ body: "Customer confirmed on call" }, null, 2),
  },
  {
    id: "ai-invoke",
    label: "Invoke AI agent",
    method: "POST" as const,
    path: "/ai/agents/agt_…/invoke",
    body: JSON.stringify({ conversation_id: "cnv_…", message_id: "msg_…" }, null, 2),
  },
];

function PlaygroundPage() {
  const [recipeId, setRecipeId] = useState(RECIPES[0].id);
  const recipe = RECIPES.find(r => r.id === recipeId)!;
  const [path, setPath] = useState(recipe.path);
  const [body, setBody] = useState(recipe.body);
  const [idempotency, setIdempotency] = useState("");

  function loadRecipe(id: string) {
    const r = RECIPES.find(x => x.id === id)!;
    setRecipeId(id);
    setPath(r.path);
    setBody(r.body);
    setIdempotency("");
  }

  const curl = useMemo(() => {
    const method = recipe.method;
    const url = `https://pilot-x-ops.lovable.app/api/v1${path}`;
    const headers: string[] = [
      `-H "Authorization: Bearer $OPSPILOT_API_KEY"`,
    ];
    if (method !== "GET") headers.push(`-H "Content-Type: application/json"`);
    if (idempotency) headers.push(`-H "Idempotency-Key: ${idempotency}"`);
    const bodyPart = method !== "GET" && body.trim() ? ` \\\n  -d '${body.replace(/'/g, "'\\''")}'` : "";
    return `curl -X ${method} "${url}" \\\n  ${headers.join(" \\\n  ")}${bodyPart}`;
  }, [recipe.method, path, body, idempotency]);

  const js = useMemo(() => {
    const opts: string[] = [`  method: "${recipe.method}"`, `  headers: { Authorization: \`Bearer \${process.env.OPSPILOT_API_KEY}\`${recipe.method !== "GET" ? `, "Content-Type": "application/json"` : ""}${idempotency ? `, "Idempotency-Key": "${idempotency}"` : ""} }`];
    if (recipe.method !== "GET" && body.trim()) opts.push(`  body: JSON.stringify(${body})`);
    return `const res = await fetch("https://pilot-x-ops.lovable.app/api/v1${path}", {\n${opts.join(",\n")}\n});\nconst data = await res.json();`;
  }, [recipe.method, path, body, idempotency]);

  return (
    <div className="p-8 max-w-5xl space-y-6">
      <header className="flex items-center gap-3">
        <TerminalSquare className="h-6 w-6 text-primary" />
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">API Playground</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Compose requests and copy them into your server-side environment. Requests are never sent from this page — API keys must live outside the browser.
          </p>
        </div>
      </header>

      <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-500 flex items-start gap-2">
        <Badge variant="outline" className="border-amber-500/40 text-amber-500 uppercase text-[10px]">Safety</Badge>
        <span>
          Paste your API key into a server-side env variable (<code>OPSPILOT_API_KEY</code>). Never embed it in browser code, mobile bundles, or client-side JavaScript.
        </span>
      </div>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Request</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="flex gap-2">
            <Select value={recipeId} onValueChange={loadRecipe}>
              <SelectTrigger className="w-[240px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                {RECIPES.map(r => <SelectItem key={r.id} value={r.id}>{r.label}</SelectItem>)}
              </SelectContent>
            </Select>
            <Badge variant="outline">{recipe.method}</Badge>
            <Input value={path} onChange={(e) => setPath(e.target.value)} placeholder="/customers" className="flex-1 font-mono text-xs" />
          </div>
          {recipe.method !== "GET" && (
            <div>
              <label className="text-xs text-muted-foreground">JSON body</label>
              <Textarea rows={8} value={body} onChange={(e) => setBody(e.target.value)} className="font-mono text-xs mt-1" />
            </div>
          )}
          <div>
            <label className="text-xs text-muted-foreground">Idempotency-Key (optional)</label>
            <Input value={idempotency} onChange={(e) => setIdempotency(e.target.value)} placeholder="e.g. onboarding-user-123" className="mt-1 font-mono text-xs" />
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <Snippet title="cURL" text={curl} />
        <Snippet title="JavaScript (fetch)" text={js} />
      </div>

      <div className="text-xs text-muted-foreground">
        See the full endpoint list in the <Link to="/app/developer/docs" className="text-primary hover:underline">API Documentation</Link>.
      </div>
    </div>
  );
}

function Snippet({ title, text }: { title: string; text: string }) {
  return (
    <Card>
      <CardHeader className="pb-2 flex-row items-center space-y-0">
        <CardTitle className="text-xs">{title}</CardTitle>
        <Button size="icon" variant="ghost" className="ml-auto h-6 w-6"
          onClick={async () => { await navigator.clipboard.writeText(text); toast.success("Copied"); }}>
          <Copy className="h-3 w-3" />
        </Button>
      </CardHeader>
      <CardContent>
        <pre className="text-[11px] font-mono whitespace-pre-wrap break-words bg-muted p-3 rounded max-h-96 overflow-auto">{text}</pre>
      </CardContent>
    </Card>
  );
}
