import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PortalShell, type PortalBranding } from "@/components/portal/portal-chrome";

type Detail = { ticket: { id: string; number: number; title: string; description: string | null; status: string; priority: string; created_at: string; updated_at: string; conversation_id: string | null }; comments: Array<{ id: string; body: string; created_at: string; author_user_id: string | null }> };

export const Route = createFileRoute("/portal/$slug/tickets/$id")({
  ssr: false,
  head: () => ({ meta: [{ title: "Ticket" }, { name: "robots", content: "noindex,nofollow" }] }),
  component: PortalTicketDetail,
});

function PortalTicketDetail() {
  const { slug, id } = Route.useParams();
  const navigate = useNavigate();
  const [branding, setBranding] = useState<PortalBranding | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const p = await fetch(`/api/public/portal/resolve?slug=${encodeURIComponent(slug)}`).then((r) => r.json());
      if (!("error" in p)) setBranding({ ...p.portal, slug });
      const r = await fetch(`/api/public/portal/tickets/${encodeURIComponent(id)}?slug=${encodeURIComponent(slug)}`, { credentials: "include" });
      if (r.status === 401) { navigate({ to: "/portal/$slug/login", params: { slug }, replace: true }); return; }
      if (r.status === 404) { setErr("Not found"); return; }
      setDetail(await r.json());
    })();
  }, [slug, id, navigate]);

  if (err) return <div className="min-h-screen grid place-items-center text-sm text-slate-500">{err}</div>;
  if (!branding || !detail) return <div className="min-h-screen grid place-items-center text-sm text-slate-500">Loading…</div>;

  return (
    <PortalShell branding={branding}>
      <div className="max-w-3xl mx-auto px-6 py-10">
        <button onClick={() => navigate({ to: "/portal/$slug/tickets", params: { slug } })} className="text-xs text-slate-500 hover:text-slate-900">← All tickets</button>
        <div className="mt-3 flex items-center gap-3">
          <span className="text-xs text-slate-500 tabular-nums">#{detail.ticket.number}</span>
          <h1 className="text-xl font-semibold text-slate-900">{detail.ticket.title}</h1>
        </div>
        <div className="text-xs text-slate-500 mt-1">Status: {detail.ticket.status} · Priority: {detail.ticket.priority} · Opened {new Date(detail.ticket.created_at).toLocaleString()}</div>
        {detail.ticket.description && (
          <div className="mt-6 p-4 rounded-xl border border-slate-200 bg-white text-sm text-slate-700 whitespace-pre-wrap">{detail.ticket.description}</div>
        )}
        <div className="mt-6">
          <div className="text-sm font-semibold text-slate-900 mb-2">Updates from our team</div>
          {detail.comments.length === 0 ? (
            <div className="p-4 rounded-xl border border-dashed border-slate-200 text-sm text-slate-500">No customer-visible updates yet.</div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
              {detail.comments.map((c) => (
                <div key={c.id} className="p-4">
                  <div className="text-xs text-slate-500 mb-1">{new Date(c.created_at).toLocaleString()}</div>
                  <div className="text-sm text-slate-800 whitespace-pre-wrap">{c.body}</div>
                </div>
              ))}
            </div>
          )}
        </div>
        {detail.ticket.conversation_id && (
          <div className="mt-6 text-sm text-slate-600">
            Related conversation: <button className="underline" onClick={() => navigate({ to: "/portal/$slug/conversations/$id", params: { slug, id: detail.ticket.conversation_id! } })}>open</button>
          </div>
        )}
      </div>
    </PortalShell>
  );
}
