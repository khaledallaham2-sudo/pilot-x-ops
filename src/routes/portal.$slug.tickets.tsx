import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PortalShell, type PortalBranding } from "@/components/portal/portal-chrome";

type T = { id: string; number: number; title: string; status: string; priority: string; created_at: string; updated_at: string };

export const Route = createFileRoute("/portal/$slug/tickets")({
  ssr: false,
  head: () => ({ meta: [{ title: "Tickets" }, { name: "robots", content: "noindex,nofollow" }] }),
  component: PortalTickets,
});

function PortalTickets() {
  const { slug } = Route.useParams();
  const navigate = useNavigate();
  const [branding, setBranding] = useState<PortalBranding | null>(null);
  const [rows, setRows] = useState<T[] | null>(null);

  useEffect(() => {
    (async () => {
      const p = await fetch(`/api/public/portal/resolve?slug=${encodeURIComponent(slug)}`).then((r) => r.json());
      if (!("error" in p)) setBranding({ ...p.portal, slug });
      const r = await fetch(`/api/public/portal/tickets?slug=${encodeURIComponent(slug)}`, { credentials: "include" });
      if (r.status === 401) { navigate({ to: "/portal/$slug/login", params: { slug }, replace: true }); return; }
      const j = await r.json();
      setRows(j.tickets ?? []);
    })();
  }, [slug, navigate]);

  if (!branding || !rows) return <div className="min-h-screen grid place-items-center text-sm text-slate-500">Loading…</div>;

  return (
    <PortalShell branding={branding}>
      <div className="max-w-4xl mx-auto px-6 py-10">
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-2xl font-semibold text-slate-900">Tickets</h1>
          <Link to="/portal/$slug/new" params={{ slug }} className="text-sm font-medium text-white px-3 py-1.5 rounded-md" style={{ background: branding.brand_color ?? "#6366F1" }}>New request</Link>
        </div>
        {rows.length === 0 ? (
          <div className="p-8 rounded-xl border border-dashed border-slate-200 text-center text-slate-500 text-sm">No tickets yet.</div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden divide-y divide-slate-100">
            {rows.map((t) => (
              <Link key={t.id} to="/portal/$slug/tickets/$id" params={{ slug, id: t.id }} className="block p-4 hover:bg-slate-50">
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-500 tabular-nums">#{t.number}</span>
                      <span className="text-sm font-semibold text-slate-900 truncate">{t.title}</span>
                    </div>
                    <div className="text-xs text-slate-500 mt-1">Priority: {t.priority} · Updated {new Date(t.updated_at).toLocaleDateString()}</div>
                  </div>
                  <span className="text-[10px] uppercase tracking-widest px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 shrink-0">{t.status}</span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </PortalShell>
  );
}
