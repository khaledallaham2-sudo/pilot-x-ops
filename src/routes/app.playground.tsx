import { createFileRoute, useSearch } from "@tanstack/react-router";
import { useState, useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { AppShell } from "@/components/app-shell";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentOrg } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sparkles, Send, Loader2, User } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { playgroundReply } from "@/lib/ai/ai.functions";
import { toast } from "sonner";

export const Route = createFileRoute("/app/playground")({
  head: () => ({ meta: [{ title: "AI Playground — OpsPilot" }] }),
  validateSearch: (s: Record<string, unknown>) => ({ agent: typeof s.agent === "string" ? s.agent : undefined }),
  component: Playground,
});

type Turn = { role: "user" | "assistant"; content: string; confidence?: number; sources?: unknown[] };

function Playground() {
  const { orgId } = useCurrentOrg();
  const { agent: agentFromUrl } = useSearch({ from: "/app/playground" });
  const [agentId, setAgentId] = useState<string | undefined>(agentFromUrl);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const runPlayground = useServerFn(playgroundReply);

  const { data: agents } = useQuery({
    queryKey: ["playground-agents", orgId], enabled: !!orgId,
    queryFn: async () => (await supabase.from("ai_agents").select("id, name, role").eq("organization_id", orgId!).order("name")).data ?? [],
  });

  useEffect(() => {
    if (!agentId && agents && agents.length > 0) setAgentId(agents[0].id);
  }, [agents, agentId]);

  useEffect(() => { scrollRef.current?.scrollTo({ top: 999999 }); }, [turns]);

  async function send() {
    if (!input.trim() || !orgId || !agentId) return;
    const message = input.trim();
    const history = turns.map((t) => ({ role: t.role, content: t.content }));
    setTurns((t) => [...t, { role: "user", content: message }]);
    setInput(""); setBusy(true);
    try {
      const res = await runPlayground({ data: { orgId, agentId, history, message } }) as unknown as { reply: string; confidence?: number; sources?: unknown[] };
      setTurns((t) => [...t, { role: "assistant", content: res.reply, confidence: res.confidence, sources: res.sources }]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally { setBusy(false); }
  }

  return (
    <AppShell title="AI Playground" subtitle="Test your agents in a sandbox">
      <div className="flex h-full">
        <div className="flex-1 flex flex-col">
          <div className="h-14 border-b border-border px-4 flex items-center gap-3">
            <Sparkles className="h-4 w-4 text-primary" />
            <Select value={agentId} onValueChange={(v) => { setAgentId(v); setTurns([]); }}>
              <SelectTrigger className="h-8 w-64 text-xs"><SelectValue placeholder="Select an agent" /></SelectTrigger>
              <SelectContent>
                {(agents ?? []).map((a) => <SelectItem key={a.id} value={a.id} className="text-xs">{a.name} · {a.role}</SelectItem>)}
              </SelectContent>
            </Select>
            <div className="text-[11px] text-muted-foreground ml-auto">Sandbox — no customers see these messages</div>
            <Button size="sm" variant="ghost" onClick={() => setTurns([])}>Reset</Button>
          </div>
          <div ref={scrollRef} className="flex-1 overflow-y-auto p-6 space-y-4 bg-gradient-to-b from-background to-muted/20">
            {turns.length === 0 && (
              <div className="text-center text-xs text-muted-foreground py-16">
                <Sparkles className="h-6 w-6 mx-auto mb-2 text-muted-foreground/50" />
                Start a conversation to test the agent.
              </div>
            )}
            {turns.map((t, i) => (
              <div key={i} className={`flex ${t.role === "user" ? "justify-end" : ""}`}>
                <div className={`max-w-[75%] rounded-lg p-3 ${t.role === "user" ? "bg-primary text-primary-foreground" : "bg-surface border border-border"}`}>
                  <div className={`text-[10px] uppercase tracking-wider mb-1 flex items-center gap-1 ${t.role === "user" ? "text-primary-foreground/70" : "text-muted-foreground"}`}>
                    {t.role === "user" ? <><User className="h-2.5 w-2.5" /> Simulated customer</> : <><Sparkles className="h-2.5 w-2.5" /> AI</>}
                    {t.confidence != null && <span className="ml-2">confidence {(t.confidence * 100).toFixed(0)}%</span>}
                  </div>
                  <div className="text-sm whitespace-pre-wrap">{t.content}</div>
                  {t.sources && t.sources.length > 0 && (
                    <div className="text-[10px] text-muted-foreground mt-2">Sources: {t.sources.length}</div>
                  )}
                </div>
              </div>
            ))}
            {busy && <div className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3 w-3 animate-spin" /> Thinking…</div>}
          </div>
          <div className="border-t border-border p-3">
            <Textarea value={input} onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (!busy) void send(); } }}
              placeholder="Type as if you were a customer… (⌘⏎ to send)" className="min-h-[80px] text-sm" />
            <div className="flex justify-end mt-2">
              <Button size="sm" onClick={send} disabled={busy || !input.trim() || !agentId} className="gap-1">
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Send
              </Button>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
