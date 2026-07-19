import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PortalShell, type PortalBranding } from "@/components/portal/portal-chrome";
import { MessageSquare, Ticket as TicketIcon, Plus, Sparkles } from "lucide-react";

type Me = { authenticated: boolean; customer?: { id: string; full_name: string; email: string | null; phone: string | null; location: string | null } };
type Resolve = { portal: PortalBranding & { enabled: boolean; conversations_enabled: boolean; tickets_enabled: boolean; new_request_enabled: boolean; ai_assistant_enabled: boolean } };

export const Route = createFileRoute("/portal/$slug/account")({
  ssr: false,
  head: () => ({ meta: [{ title: "My support" }, { name: "robots", content: "noindex,nofollow" }] }),
  component: PortalAccount,
});

function PortalAccount() {
  const { slug } = Route.useParams();
  const navigate = useNavigate();
  const [branding, setBranding] = useState<(PortalBranding & { conversations_enabled?: boolean; tickets_enabled?: boolean; new_request_enabled?: boolean; ai_assistant_enabled?: boolean }) | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [convCount, setConvCount] = useState<number | null>(null);
  const [ticketCount, setTicketCount] = useState<number | null>(null);

  useEffect(() => {
    (async () => {
      const [pRaw, mRaw] = await Promise.all([
        fetch(`/api/public/portal/resolve?slug=${encodeURIComponent(slug)}`).then((r) => r.json()) as Promise<Resolve | { error: string }>,
        fetch(`/api/public/portal/me?slug=${encodeURIComponent(slug)}`, { credentials: "include" }).then((r) => r.json()) as Promise<Me>,
      ]);
      if (!("error" in pRaw)) setBranding({ ...pRaw.portal, slug });
      setMe(mRaw);
      if (!mRaw.authenticated) navigate({ to: "/portal/$slug/login", params: { slug }, replace: true });
    })();
  }, [slug, navigate]);

  useEffect(() => {
    if (!me?.authenticated) return;
    Promise.all([
      fetch(`/api/public/portal/conversations?slug=${encodeURIComponent(slug)}`, { credentials: "include" }).then((r) => r.json()),
      fetch(`/api/public/portal/tickets?slug=${encodeURIComponent(slug)}`, { credentials: "include" }).then((r) => r.json()),
    ]).then(([c, t]) => {
      setConvCount(Array.isArray(c.conversations) ? c.conversations.length : 0);
      setTicketCount(Array.isArray(t.tickets) ? t.tickets.length : 0);
    }).catch(() => { setConvCount(0); setTicketCount(0); });
  }, [me, slug]);

  async function signOut() {
    await fetch(`/api/public/portal/logout`, { method: "POST", credentials: "include" });
    navigate({ to: "/portal/$slug", params: { slug }, replace: true });
  }

  if (!branding || !me?.authenticated || !me.customer) return <div className="min-h-screen grid place-items-center text-slate-500 text-sm">Loading…</div>;

  const brand = branding.brand_color ?? "#6366F1";

  return (
    <PortalShell branding={branding} right={<button onClick={signOut} className="text-sm text-slate-500 hover:text-slate-900">Sign out</button>}>
      <div className="max-w-4xl mx-auto px-6 py-12 space-y-8">
        <header>
          <div className="text-xs uppercase tracking-widest text-slate-500">My support</div>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900">Welcome back, {me.customer.full_name.split(" ")[0]}</h1>
        </header>

        <div className="grid sm:grid-cols-3 gap-4">
          {branding.conversations_enabled !== false && (
            <Link to="/portal/$slug/conversations" params={{ slug }} className="p-5 rounded-xl border border-slate-200 bg-white hover:shadow-sm transition-shadow block">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900"><MessageSquare className="h-4 w-4" style={{ color: brand }} /> Conversations</div>
              <div className="text-xs text-slate-500 mt-1">Your messages with our team</div>
              <div className="mt-3 text-2xl font-semibold text-slate-900">{convCount ?? "…"}</div>
            </Link>
          )}
          {branding.tickets_enabled !== false && (
            <Link to="/portal/$slug/tickets" params={{ slug }} className="p-5 rounded-xl border border-slate-200 bg-white hover:shadow-sm transition-shadow block">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900"><TicketIcon className="h-4 w-4" style={{ color: brand }} /> Tickets</div>
              <div className="text-xs text-slate-500 mt-1">Requests you've submitted</div>
              <div className="mt-3 text-2xl font-semibold text-slate-900">{ticketCount ?? "…"}</div>
            </Link>
          )}
          {branding.new_request_enabled !== false && (
            <Link to="/portal/$slug/new" params={{ slug }} className="p-5 rounded-xl border border-dashed border-slate-300 bg-white hover:border-slate-400 transition-colors block">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900"><Plus className="h-4 w-4" style={{ color: brand }} /> New request</div>
              <div className="text-xs text-slate-500 mt-1">Get help with something new</div>
              <div className="mt-3 text-sm text-slate-500">Start →</div>
            </Link>
          )}
        </div>

        {branding.ai_assistant_enabled && (
          <Link to="/portal/$slug/ask" params={{ slug }} className="p-5 rounded-xl bg-white border border-slate-200 flex items-center gap-3 hover:shadow-sm">
            <div className="h-10 w-10 rounded-lg grid place-items-center text-white" style={{ background: brand }}><Sparkles className="h-5 w-5" /></div>
            <div className="flex-1">
              <div className="text-sm font-semibold text-slate-900">Ask the assistant</div>
              <div className="text-xs text-slate-500">Get instant answers from our help center.</div>
            </div>
            <div className="text-sm text-slate-500">Open →</div>
          </Link>
        )}

        <section className="p-5 rounded-xl border border-slate-200 bg-white">
          <div className="text-sm font-semibold text-slate-900">Your profile</div>
          <dl className="mt-3 text-sm text-slate-600 grid grid-cols-2 gap-3">
            <div><dt className="text-xs text-slate-400">Name</dt><dd>{me.customer.full_name}</dd></div>
            <div><dt className="text-xs text-slate-400">Email</dt><dd>{me.customer.email}</dd></div>
            {me.customer.phone && <div><dt className="text-xs text-slate-400">Phone</dt><dd>{me.customer.phone}</dd></div>}
            {me.customer.location && <div><dt className="text-xs text-slate-400">Location</dt><dd>{me.customer.location}</dd></div>}
          </dl>
        </section>
      </div>
    </PortalShell>
  );
}
