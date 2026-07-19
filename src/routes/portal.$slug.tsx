import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Search, ArrowRight, MessageCircle } from "lucide-react";
import { PortalShell, type PortalBranding } from "@/components/portal/portal-chrome";

type ResolveResp = { portal: PortalBranding & { enabled: boolean; kb_enabled: boolean; support_description: string | null; allow_public_indexing: boolean } };
type ListResp = { portal: PortalBranding & { allow_public_indexing: boolean }; articles: Array<{ id: string; title: string; slug: string | null; excerpt: string | null; updated_at: string }> };

export const Route = createFileRoute("/portal/$slug")({
  ssr: false,
  head: ({ params }) => ({
    meta: [
      { title: `Support Center — ${params.slug}` },
      { name: "description", content: "Search our help center or contact support." },
    ],
  }),
  component: PortalHome,
});

function PortalHome() {
  const { slug } = Route.useParams();
  const [state, setState] = useState<{ loading: boolean; error: string | null; data: ListResp | null }>({ loading: true, error: null, data: null });
  const [q, setQ] = useState("");
  const [results, setResults] = useState<ListResp["articles"] | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const resolve = await fetch(`/api/public/portal/resolve?slug=${encodeURIComponent(slug)}`).then((r) => r.json()) as ResolveResp | { error: string };
        if (!alive) return;
        if ("error" in resolve) { setState({ loading: false, error: resolve.error, data: null }); return; }
        const list = await fetch(`/api/public/portal/knowledge?slug=${encodeURIComponent(slug)}`).then((r) => r.json()) as ListResp | { error: string };
        if (!alive) return;
        if ("error" in list) { setState({ loading: false, error: null, data: { portal: { ...resolve.portal, allow_public_indexing: resolve.portal.allow_public_indexing } as never, articles: [] } }); return; }
        setState({ loading: false, error: null, data: list });
      } catch {
        if (alive) setState({ loading: false, error: "network", data: null });
      }
    })();
    return () => { alive = false; };
  }, [slug]);

  useEffect(() => {
    if (!q.trim()) { setResults(null); return; }
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/public/portal/knowledge/search?slug=${encodeURIComponent(slug)}&q=${encodeURIComponent(q)}`).then((r) => r.json());
        setResults(r.results ?? []);
      } catch { setResults([]); }
    }, 220);
    return () => clearTimeout(t);
  }, [q, slug]);

  // Configure robots meta based on portal indexing preference (best-effort client-side)
  useEffect(() => {
    if (!state.data) return;
    const allow = state.data.portal.allow_public_indexing;
    let el = document.querySelector('meta[name="robots"]');
    if (!el) { el = document.createElement("meta"); el.setAttribute("name", "robots"); document.head.appendChild(el); }
    el.setAttribute("content", allow ? "index,follow" : "noindex,nofollow");
  }, [state.data]);

  const branding = useMemo<PortalBranding | null>(() => state.data ? { ...state.data.portal, slug } : null, [state.data, slug]);

  if (state.loading) return <div className="min-h-screen bg-slate-50 grid place-items-center text-slate-500 text-sm">Loading…</div>;
  if (!branding) return (
    <div className="min-h-screen bg-slate-50 grid place-items-center text-center p-6">
      <div>
        <div className="text-5xl mb-3">🔒</div>
        <div className="text-lg font-semibold text-slate-900">Support portal not available</div>
        <div className="text-sm text-slate-500 mt-1">This support portal doesn't exist or hasn't been enabled.</div>
      </div>
    </div>
  );

  const brand = branding.brand_color ?? "#6366F1";

  return (
    <PortalShell branding={branding} right={
      <Link to="/portal/$slug/login" params={{ slug }} className="px-3 py-1.5 rounded-md text-sm font-medium text-white" style={{ background: brand }}>
        Sign in
      </Link>
    }>
      <section className="px-6 pt-14 pb-16" style={{ background: `linear-gradient(180deg, ${brand}12, transparent)` }}>
        <div className="max-w-3xl mx-auto text-center">
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900">{branding.welcome_message ?? "How can we help you today?"}</h1>
          <div className="mt-8 relative">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search for answers…"
              className="w-full h-14 pl-12 pr-4 rounded-xl border border-slate-200 bg-white text-base outline-none focus:border-slate-400 shadow-sm"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter" && results && results.length > 0 && results[0].slug) {
                  navigate({ to: "/portal/$slug/kb/$articleSlug", params: { slug, articleSlug: results[0].slug } });
                }
              }}
            />
            {results && (
              <div className="absolute left-0 right-0 mt-2 rounded-xl border border-slate-200 bg-white shadow-lg overflow-hidden max-h-[420px] overflow-y-auto text-left z-10">
                {results.length === 0 ? (
                  <div className="p-4 text-sm text-slate-500">No results. <Link to="/portal/$slug/login" params={{ slug }} className="underline">Contact support</Link>.</div>
                ) : results.map((r) => (
                  <Link key={r.id} to="/portal/$slug/kb/$articleSlug" params={{ slug, articleSlug: r.slug ?? r.id }} className="block px-4 py-3 hover:bg-slate-50 border-b border-slate-100 last:border-0">
                    <div className="text-sm font-medium text-slate-900">{r.title}</div>
                    {r.excerpt && <div className="text-xs text-slate-500 mt-0.5 line-clamp-2">{r.excerpt}</div>}
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="max-w-5xl mx-auto px-6 py-10">
        <div className="flex items-baseline justify-between mb-4">
          <h2 className="text-lg font-semibold text-slate-900">Popular articles</h2>
          <Link to="/portal/$slug/kb" params={{ slug }} className="text-sm text-slate-500 hover:text-slate-900 inline-flex items-center gap-1">Browse all <ArrowRight className="h-3.5 w-3.5" /></Link>
        </div>
        {state.data && state.data.articles.length > 0 ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {state.data.articles.slice(0, 6).map((a) => (
              <Link key={a.id} to="/portal/$slug/kb/$articleSlug" params={{ slug, articleSlug: a.slug ?? a.id }} className="p-5 bg-white border border-slate-200 rounded-xl hover:shadow-md transition-shadow">
                <div className="text-sm font-semibold text-slate-900">{a.title}</div>
                {a.excerpt && <div className="text-xs text-slate-500 mt-1 line-clamp-3">{a.excerpt}</div>}
              </Link>
            ))}
          </div>
        ) : (
          <div className="p-8 rounded-xl border border-dashed border-slate-200 text-center text-slate-500 text-sm">No articles published yet.</div>
        )}
      </section>

      <section className="max-w-5xl mx-auto px-6 pb-12">
        <div className="p-6 rounded-2xl border border-slate-200 bg-white flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-lg grid place-items-center text-white" style={{ background: brand }}><MessageCircle className="h-5 w-5" /></div>
            <div>
              <div className="text-sm font-semibold text-slate-900">Still need help?</div>
              <div className="text-xs text-slate-500">Sign in to your account to see conversations, tickets, and start new requests.</div>
            </div>
          </div>
          <Link to="/portal/$slug/login" params={{ slug }} className="px-4 py-2 rounded-md text-sm font-medium text-white shrink-0" style={{ background: brand }}>Sign in</Link>
        </div>
      </section>
    </PortalShell>
  );
}
