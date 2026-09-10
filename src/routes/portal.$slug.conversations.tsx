import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PortalShell, type PortalBranding } from "@/components/portal/portal-chrome";

type Conv = { id: string; subject: string | null; status: string; last_message_at: string | null; last_message_preview: string | null; channel: string };

export const Route = createFileRoute("/portal/$slug/conversations")({
  ssr: false,
  head: () => ({ meta: [{ title: "Conversations" }, { name: "robots", content: "noindex,nofollow" }] }),
  component: PortalConversations,
});

function PortalConversations() {
  const { slug } = Route.useParams();
  const navigate = useNavigate();
  const [branding, setBranding] = useState<PortalBranding | null>(null);
  const [convs, setConvs] = useState<Conv[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const p = await fetch(`/api/public/portal/resolve?slug=${encodeURIComponent(slug)}`).then((r) => r.json());
      if ("error" in p) return setErr("unavailable");
      setBranding({ ...p.portal, slug });
      const r = await fetch(`/api/public/portal/conversations?slug=${encodeURIComponent(slug)}`, { credentials: "include" });
      if (r.status === 401) { navigate({ to: "/portal/$slug/login", params: { slug }, replace: true }); return; }
      const j = await r.json();
      setConvs(j.conversations ?? []);
    })();
  }, [slug, navigate]);

  if (err) return <div className="min-h-screen grid place-items-center text-sm text-slate-500">Unavailable</div>;
  if (!branding || !convs) return <div className="min-h-screen grid place-items-center text-sm text-slate-500">Loading…</div>;

  return (
    <PortalShell branding={branding}>
      <div className="max-w-4xl mx-auto px-6 py-10">
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-2xl font-semibold text-slate-900">Conversations</h1>
          <Link to="/portal/$slug/new" params={{ slug }} className="text-sm font-medium text-white px-3 py-1.5 rounded-md" style={{ background: branding.brand_color ?? "#6366F1" }}>New request</Link>
        </div>
        {convs.length === 0 ? (
          <div className="p-8 rounded-xl border border-dashed border-slate-200 text-center text-slate-500 text-sm">You don't have any conversations yet.</div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden divide-y divide-slate-100">
            {convs.map((c) => (
              <Link key={c.id} to="/portal/$slug/conversations/$id" params={{ slug, id: c.id }} className="block p-4 hover:bg-slate-50">
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 truncate">{c.subject ?? "(no subject)"}</span>
                      <span className="text-[10px] uppercase tracking-widest px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">{c.status}</span>
                    </div>
                    <div className="text-xs text-slate-500 mt-1 line-clamp-1">{c.last_message_preview ?? "—"}</div>
                  </div>
                  <div className="text-xs text-slate-400 shrink-0">{c.last_message_at ? new Date(c.last_message_at).toLocaleDateString() : ""}</div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </PortalShell>
  );
}
