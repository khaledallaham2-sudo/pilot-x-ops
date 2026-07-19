import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PortalShell, type PortalBranding } from "@/components/portal/portal-chrome";

type Resp = {
  article: { id: string; title: string; slug: string | null; excerpt: string | null; body: string | null; updated_at: string; published_at: string | null };
  related: Array<{ id: string; title: string; slug: string | null; excerpt: string | null }>;
};

export const Route = createFileRoute("/portal/$slug/kb/$articleSlug")({
  ssr: false,
  head: ({ params }) => ({ meta: [{ title: `${params.articleSlug} — Help` }] }),
  component: ArticleView,
});

function ArticleView() {
  const { slug, articleSlug } = Route.useParams();
  const [branding, setBranding] = useState<PortalBranding | null>(null);
  const [data, setData] = useState<Resp | null>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    (async () => {
      const [portalR, articleR] = await Promise.all([
        fetch(`/api/public/portal/resolve?slug=${encodeURIComponent(slug)}`).then((r) => r.json()),
        fetch(`/api/public/portal/knowledge/${encodeURIComponent(articleSlug)}?portal=${encodeURIComponent(slug)}`).then((r) => r.json()),
      ]);
      if (!("error" in portalR)) setBranding({ ...portalR.portal, slug });
      if ("error" in articleR) setNotFound(true); else setData(articleR);
    })();
  }, [slug, articleSlug]);

  useEffect(() => {
    if (!data) return;
    document.title = `${data.article.title} — Help`;
    let desc = document.querySelector('meta[name="description"]');
    if (!desc) { desc = document.createElement("meta"); desc.setAttribute("name", "description"); document.head.appendChild(desc); }
    desc.setAttribute("content", data.article.excerpt ?? data.article.title);
  }, [data]);

  if (!branding) return <div className="min-h-screen grid place-items-center text-slate-500 text-sm">Loading…</div>;
  if (notFound) return (
    <PortalShell branding={branding}>
      <div className="max-w-3xl mx-auto px-6 py-16 text-center">
        <h1 className="text-2xl font-semibold">Article not found</h1>
        <Link to="/portal/$slug/kb" params={{ slug }} className="mt-4 inline-block text-sm underline">Back to knowledge base</Link>
      </div>
    </PortalShell>
  );
  if (!data) return <div className="min-h-screen grid place-items-center text-slate-500 text-sm">Loading article…</div>;

  const { article, related } = data;
  return (
    <PortalShell branding={branding}>
      <article className="max-w-3xl mx-auto px-6 py-12">
        <Link to="/portal/$slug/kb" params={{ slug }} className="text-sm text-slate-500 hover:text-slate-900">← Knowledge base</Link>
        <h1 className="mt-3 text-3xl font-semibold text-slate-900 tracking-tight">{article.title}</h1>
        {article.published_at && <div className="mt-2 text-xs text-slate-500">Updated {new Date(article.updated_at).toLocaleDateString()}</div>}
        <div className="prose prose-slate mt-8 max-w-none whitespace-pre-wrap text-[15px] leading-7">
          {article.body ?? article.excerpt ?? ""}
        </div>
        {related.length > 0 && (
          <section className="mt-14 pt-8 border-t border-slate-200">
            <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-widest">Related articles</h2>
            <div className="mt-4 grid sm:grid-cols-3 gap-4">
              {related.map((r) => (
                <Link key={r.id} to="/portal/$slug/kb/$articleSlug" params={{ slug, articleSlug: r.slug ?? r.id }} className="p-4 rounded-lg border border-slate-200 bg-white hover:shadow-sm">
                  <div className="text-sm font-medium">{r.title}</div>
                  {r.excerpt && <div className="text-xs text-slate-500 mt-1 line-clamp-2">{r.excerpt}</div>}
                </Link>
              ))}
            </div>
          </section>
        )}
      </article>
    </PortalShell>
  );
}
