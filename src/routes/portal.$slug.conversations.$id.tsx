import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { PortalShell, type PortalBranding } from "@/components/portal/portal-chrome";
import { Send } from "lucide-react";

type Msg = { id: string; role: "customer" | "ai" | "agent" | "system"; body: string; author: string | null; at: string };
type Detail = { conversation: { id: string; subject: string | null; status: string; last_message_at: string; created_at: string }; messages: Msg[] };

export const Route = createFileRoute("/portal/$slug/conversations/$id")({
  ssr: false,
  head: () => ({ meta: [{ title: "Conversation" }, { name: "robots", content: "noindex,nofollow" }] }),
  component: PortalConversationDetail,
});

function PortalConversationDetail() {
  const { slug, id } = Route.useParams();
  const navigate = useNavigate();
  const [branding, setBranding] = useState<PortalBranding | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  async function load() {
    const r = await fetch(`/api/public/portal/conversations/${encodeURIComponent(id)}?slug=${encodeURIComponent(slug)}`, { credentials: "include" });
    if (r.status === 401) { navigate({ to: "/portal/$slug/login", params: { slug }, replace: true }); return; }
    if (r.status === 404) { setErr("Not found"); return; }
    const j = await r.json();
    setDetail(j);
  }

  useEffect(() => {
    (async () => {
      const p = await fetch(`/api/public/portal/resolve?slug=${encodeURIComponent(slug)}`).then((r) => r.json());
      if (!("error" in p)) setBranding({ ...p.portal, slug });
      await load();
    })();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, slug]);

  useEffect(() => { if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight; }, [detail?.messages.length]);

  async function send() {
    if (!reply.trim() || sending) return;
    setSending(true);
    const r = await fetch(`/api/public/portal/conversations/${encodeURIComponent(id)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ slug, body: reply.trim() }),
    });
    setSending(false);
    if (r.status === 429) { setErr("You're sending too fast. Try again in a moment."); return; }
    if (!r.ok) { setErr("Message could not be sent."); return; }
    setReply("");
    setErr(null);
    await load();
  }

  if (err && !detail) return <div className="min-h-screen grid place-items-center text-sm text-slate-500">{err}</div>;
  if (!branding || !detail) return <div className="min-h-screen grid place-items-center text-sm text-slate-500">Loading…</div>;

  const brand = branding.brand_color ?? "#6366F1";
  const closed = detail.conversation.status === "closed";

  return (
    <PortalShell branding={branding}>
      <div className="max-w-3xl mx-auto px-6 py-10">
        <div className="mb-4">
          <button onClick={() => navigate({ to: "/portal/$slug/conversations", params: { slug } })} className="text-xs text-slate-500 hover:text-slate-900">← All conversations</button>
        </div>
        <h1 className="text-xl font-semibold text-slate-900">{detail.conversation.subject ?? "(no subject)"}</h1>
        <div className="text-xs text-slate-500 mt-1">Status: {detail.conversation.status} · Started {new Date(detail.conversation.created_at).toLocaleDateString()}</div>

        <div ref={scroller} className="mt-6 space-y-3 max-h-[60vh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-4">
          {detail.messages.length === 0 ? (
            <div className="text-sm text-slate-500">No messages yet.</div>
          ) : detail.messages.map((m) => (
            <div key={m.id} className={`flex ${m.role === "customer" ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[80%] rounded-lg px-3 py-2 text-sm whitespace-pre-wrap ${m.role === "customer" ? "text-white" : "bg-slate-100 text-slate-900"}`} style={m.role === "customer" ? { background: brand } : {}}>
                {m.role !== "customer" && <div className="text-[10px] uppercase tracking-widest opacity-70 mb-0.5">{m.author ?? (m.role === "ai" ? "Assistant" : "Support")}</div>}
                {m.body}
                <div className={`text-[10px] mt-1 ${m.role === "customer" ? "text-white/70" : "text-slate-400"}`}>{new Date(m.at).toLocaleString()}</div>
              </div>
            </div>
          ))}
        </div>

        {closed ? (
          <div className="mt-4 p-4 rounded-xl border border-dashed border-slate-200 text-sm text-slate-500 text-center">This conversation is closed. <button onClick={() => navigate({ to: "/portal/$slug/new", params: { slug } })} className="underline">Start a new request</button>.</div>
        ) : (
          <div className="mt-4">
            <textarea
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              placeholder="Write a reply…"
              rows={4}
              className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm outline-none focus:border-slate-400"
            />
            {err && <div className="text-xs text-red-600 mt-2">{err}</div>}
            <div className="mt-2 flex justify-end">
              <button disabled={sending || !reply.trim()} onClick={send} className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-white text-sm font-medium disabled:opacity-50" style={{ background: brand }}>
                <Send className="h-4 w-4" /> Send
              </button>
            </div>
          </div>
        )}
      </div>
    </PortalShell>
  );
}
