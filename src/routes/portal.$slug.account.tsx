import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PortalShell, type PortalBranding } from "@/components/portal/portal-chrome";

// Stage A: minimal account landing. Stage B fills in conversations, tickets,
// support-request form, and the portal AI assistant, all reading from
// server-side endpoints that derive identity from the portal session cookie.

type Me = { authenticated: boolean; customer?: { id: string; full_name: string; email: string | null; phone: string | null; location: string | null }; expiresAt?: string };

export const Route = createFileRoute("/portal/$slug/account")({
  ssr: false,
  head: () => ({ meta: [{ title: "My support" }, { name: "robots", content: "noindex,nofollow" }] }),
  component: PortalAccount,
});

function PortalAccount() {
  const { slug } = Route.useParams();
  const navigate = useNavigate();
  const [branding, setBranding] = useState<PortalBranding | null>(null);
  const [me, setMe] = useState<Me | null>(null);

  useEffect(() => {
    (async () => {
      const [p, m] = await Promise.all([
        fetch(`/api/public/portal/resolve?slug=${encodeURIComponent(slug)}`).then((r) => r.json()),
        fetch(`/api/public/portal/me?slug=${encodeURIComponent(slug)}`, { credentials: "include" }).then((r) => r.json()),
      ]);
      if (!("error" in p)) setBranding({ ...p.portal, slug });
      setMe(m);
      if (!m.authenticated) navigate({ to: "/portal/$slug/login", params: { slug }, replace: true });
    })();
  }, [slug, navigate]);

  async function signOut() {
    await fetch(`/api/public/portal/logout`, { method: "POST", credentials: "include" });
    navigate({ to: "/portal/$slug", params: { slug }, replace: true });
  }

  if (!branding || !me?.authenticated || !me.customer) return <div className="min-h-screen grid place-items-center text-slate-500 text-sm">Loading…</div>;

  return (
    <PortalShell branding={branding} right={
      <button onClick={signOut} className="text-sm text-slate-500 hover:text-slate-900">Sign out</button>
    }>
      <div className="max-w-4xl mx-auto px-6 py-12 space-y-8">
        <header>
          <div className="text-xs uppercase tracking-widest text-slate-500">My support</div>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900">Welcome back, {me.customer.full_name.split(" ")[0]}</h1>
        </header>

        <div className="grid sm:grid-cols-3 gap-4">
          {[
            { title: "Conversations", desc: "Your messages with our team.", cta: "View" },
            { title: "Tickets", desc: "Requests you've submitted.", cta: "View" },
            { title: "New request", desc: "Get help with something new.", cta: "Start" },
          ].map((c) => (
            <div key={c.title} className="p-5 rounded-xl border border-slate-200 bg-white">
              <div className="text-sm font-semibold text-slate-900">{c.title}</div>
              <div className="text-xs text-slate-500 mt-1">{c.desc}</div>
              <div className="mt-4 text-xs text-slate-400">Available in the next update.</div>
            </div>
          ))}
        </div>

        <section className="p-5 rounded-xl border border-slate-200 bg-white">
          <div className="text-sm font-semibold text-slate-900">Your profile</div>
          <dl className="mt-3 text-sm text-slate-600 grid grid-cols-2 gap-3">
            <div><dt className="text-xs text-slate-400">Name</dt><dd>{me.customer.full_name}</dd></div>
            <div><dt className="text-xs text-slate-400">Email</dt><dd>{me.customer.email}</dd></div>
            {me.customer.phone && <div><dt className="text-xs text-slate-400">Phone</dt><dd>{me.customer.phone}</dd></div>}
            {me.customer.location && <div><dt className="text-xs text-slate-400">Location</dt><dd>{me.customer.location}</dd></div>}
          </dl>
        </section>

        <div className="text-center">
          <Link to="/portal/$slug/kb" params={{ slug }} className="text-sm underline text-slate-600">Browse help articles</Link>
        </div>
      </div>
    </PortalShell>
  );
}
