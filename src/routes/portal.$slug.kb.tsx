import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { PortalShell, type PortalBranding } from "@/components/portal/portal-chrome";

type ListResp = { portal: PortalBranding & { allow_public_indexing: boolean }; articles: Array<{ id: string; title: string; slug: string | null; excerpt: string | null; updated_at: string }> };

export const Route = createFileRoute("/portal/$slug/kb")({
  ssr: false,
  head: ({ params }) => ({ meta: [{ title: `Knowledge Base — ${params.slug}` }] }),
  component: KbList,
});

function KbList() {
  const { slug } = Route.useParams();
  const [data, setData] = useState<ListResp | null>(null);
  const [q, setQ] = useState("");
  const [filtered, setFiltered] = useState<ListResp["articles"] | null>(null);

  useEffect(() => {
    fetch(`/api/public/portal/knowledge?slug=${encodeURIComponent(slug)}`)
      .then((r) => r.json()).then((r) => { if (!("error" in r)) setData(r); });
  }, [slug]);

  useEffect(() => {
    if (!q.trim()) { setFiltered(null); return; }
    const t = setTimeout(async () => {
      const r = await fetch(`/api/public/portal/knowledge/search?slug=${encodeURIComponent(slug)}&q=${encodeURIComponent(q)}`).then((r) => r.json());
      setFiltered(r.results ?? []);
    }, 220);
    return () => clearTimeout(t);
  }, [q, slug]);

  if (!data) return <div className="min-h-screen grid place-items-center text-slate-500 text-sm">Loading…</div>;
  const branding = { ...data.portal, slug };
  const items = filtered ?? data.articles;
  return (
    <PortalShell branding={branding}>
      <div className="max-w-4xl mx-auto px-6 py-10">
        <h1 className="text-2xl font-semibold text-slate-900 mb-6">Knowledge Base</h1>
        <div className="relative mb-6">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search articles…" className="w-full h-11 pl-10 pr-4 rounded-lg border border-slate-200 bg-white outline-none focus:border-slate-400" />
        </div>
        {items.length === 0 ? (
          <div className="p-8 rounded-xl border border-dashed border-slate-200 text-center text-slate-500 text-sm">No articles found.</div>
        ) : (
          <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white overflow-hidden">
            {items.map((a) => (
              <Link key={a.id} to="/portal/$slug/kb/$articleSlug" params={{ slug, articleSlug: a.slug ?? a.id }} className="block p-5 hover:bg-slate-50">
                <div className="text-sm font-semibold text-slate-900">{a.title}</div>
                {a.excerpt && <div className="text-xs text-slate-500 mt-1 line-clamp-2">{a.excerpt}</div>}
              </Link>
            ))}
          </div>
        )}
      </div>
    </PortalShell>
  );
}
