import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { PortalShell, type PortalBranding } from "@/components/portal/portal-chrome";
import { Sparkles, Send } from "lucide-react";

type AskResp = {
  reply: string; confidence: number; answered: boolean;
  sources: Array<{ articleId: string; title: string; slug: string | null; similarity: number }>;
};

export const Route = createFileRoute("/portal/$slug/ask")({
  ssr: false,
  head: () => ({ meta: [{ title: "Ask the assistant" }, { name: "robots", content: "noindex,nofollow" }] }),
  component: AskAssistant,
});

function AskAssistant() {
  const { slug } = Route.useParams();
  const navigate = useNavigate();
  const [branding, setBranding] = useState<(PortalBranding & { ai_assistant_enabled?: boolean; ai_assistant_public?: boolean; new_request_enabled?: boolean }) | null>(null);
  const [history, setHistory] = useState<Array<{ role: "user" | "assistant"; body: string; sources?: AskResp["sources"]; answered?: boolean }>>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    (async () => {
      const p = await fetch(`/api/public/portal/resolve?slug=${encodeURIComponent(slug)}`).then((r) => r.json());
      if ("error" in p || !p.portal.ai_assistant_enabled) { setErr("The assistant isn't available."); return; }
      setBranding({ ...p.portal, slug });
      if (!p.portal.ai_assistant_public) {
        const me = await fetch(`/api/public/portal/me?slug=${encodeURIComponent(slug)}`, { credentials: "include" }).then((r) => r.json());
        if (!me.authenticated) navigate({ to: "/portal/$slug/login", params: { slug }, replace: true });
      }
    })();
  }, [slug, navigate]);

  useEffect(() => { if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight; }, [history.length, busy]);

  async function send() {
    if (!q.trim() || busy) return;
    const question = q.trim();
    setHistory((h) => [...h, { role: "user", body: question }]);
    setQ(""); setBusy(true); setErr(null);
    const r = await fetch(`/api/public/portal/ai/ask`, {
      method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include",
      body: JSON.stringify({ slug, question }),
    });
    setBusy(false);
    if (r.status === 429) { setErr("You've asked a lot recently — please try again later."); return; }
    if (r.status === 401) { navigate({ to: "/portal/$slug/login", params: { slug }, replace: true }); return; }
    const j: AskResp = await r.json();
    setHistory((h) => [...h, { role: "assistant", body: j.reply, sources: j.sources, answered: j.answered }]);
  }

  if (err && !branding) return <div className="min-h-screen grid place-items-center text-sm text-slate-500">{err}</div>;
  if (!branding) return <div className="min-h-screen grid place-items-center text-sm text-slate-500">Loading…</div>;
  const brand = branding.brand_color ?? "#6366F1";

  return (
    <PortalShell branding={branding}>
      <div className="max-w-3xl mx-auto px-6 py-10">
        <div className="flex items-center gap-3 mb-6">
          <div className="h-10 w-10 rounded-lg grid place-items-center text-white" style={{ background: brand }}><Sparkles className="h-5 w-5" /></div>
          <div>
            <h1 className="text-xl font-semibold text-slate-900">Ask the assistant</h1>
            <p className="text-xs text-slate-500">Answers come from our help center only.</p>
          </div>
        </div>

        <div ref={scroller} className="rounded-xl border border-slate-200 bg-white p-4 min-h-[300px] max-h-[60vh] overflow-y-auto space-y-3">
          {history.length === 0 ? (
            <div className="text-sm text-slate-500 text-center py-16">Ask a question to get started.</div>
          ) : history.map((m, i) => (
            <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[85%] rounded-lg px-3 py-2 text-sm whitespace-pre-wrap ${m.role === "user" ? "text-white" : "bg-slate-100 text-slate-900"}`} style={m.role === "user" ? { background: brand } : {}}>
                {m.body}
                {m.role === "assistant" && m.sources && m.sources.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-slate-200 space-y-1">
                    <div className="text-[10px] uppercase tracking-widest text-slate-500">Sources</div>
                    {m.sources.map((s) => (
                      <Link key={s.articleId} to="/portal/$slug/kb/$articleSlug" params={{ slug, articleSlug: s.slug ?? s.articleId }} className="block text-xs underline text-slate-700">{s.title}</Link>
                    ))}
                  </div>
                )}
                {m.role === "assistant" && m.answered === false && branding.new_request_enabled !== false && (
                  <div className="mt-2"><Link to="/portal/$slug/new" params={{ slug }} className="text-xs underline">Send this to support →</Link></div>
                )}
              </div>
            </div>
          ))}
          {busy && <div className="text-xs text-slate-500">Thinking…</div>}
        </div>

        <div className="mt-4">
          <div className="flex gap-2">
            <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()} placeholder="Ask a question…" className="flex-1 h-11 px-3 rounded-md border border-slate-200 bg-white text-sm outline-none focus:border-slate-400" />
            <button disabled={busy || !q.trim()} onClick={send} className="px-4 py-2 rounded-md text-white text-sm font-medium disabled:opacity-50 inline-flex items-center gap-2" style={{ background: brand }}>
              <Send className="h-4 w-4" /> Send
            </button>
          </div>
          {err && <div className="text-xs text-red-600 mt-2">{err}</div>}
        </div>
      </div>
    </PortalShell>
  );
}
