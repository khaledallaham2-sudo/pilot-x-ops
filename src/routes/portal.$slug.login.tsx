import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PortalShell, type PortalBranding } from "@/components/portal/portal-chrome";

export const Route = createFileRoute("/portal/$slug/login")({
  ssr: false,
  head: () => ({ meta: [{ title: "Sign in" }, { name: "robots", content: "noindex,nofollow" }] }),
  component: PortalLogin,
});

function PortalLogin() {
  const { slug } = Route.useParams();
  const [branding, setBranding] = useState<PortalBranding | null>(null);
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");

  useEffect(() => {
    fetch(`/api/public/portal/resolve?slug=${encodeURIComponent(slug)}`)
      .then((r) => r.json()).then((r) => { if (!("error" in r)) setBranding({ ...r.portal, slug }); });
  }, [slug]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setStatus("sending");
    await fetch(`/api/public/portal/magic-link/request`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug, email: email.trim() }),
    });
    setStatus("sent");
  }

  if (!branding) return <div className="min-h-screen grid place-items-center text-slate-500 text-sm">Loading…</div>;
  const brand = branding.brand_color ?? "#6366F1";
  return (
    <PortalShell branding={branding}>
      <div className="max-w-md mx-auto px-6 py-16">
        <h1 className="text-2xl font-semibold text-slate-900">Sign in to your account</h1>
        <p className="text-sm text-slate-500 mt-2">Enter the email you use with {branding.portal_name || branding.organization_name}. We'll email you a secure one-time link.</p>
        {status === "sent" ? (
          <div className="mt-8 p-5 rounded-lg border border-slate-200 bg-white text-sm text-slate-700">
            If an account exists for <strong>{email}</strong>, we've sent you a secure sign-in link. It expires in 15 minutes and can only be used once.
          </div>
        ) : (
          <form onSubmit={submit} className="mt-8 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Email address</label>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
                className="w-full h-11 px-3 rounded-md border border-slate-200 bg-white outline-none focus:border-slate-400"
                autoComplete="email" autoFocus />
            </div>
            <button type="submit" disabled={status === "sending"} className="w-full h-11 rounded-md text-white text-sm font-medium disabled:opacity-60" style={{ background: brand }}>
              {status === "sending" ? "Sending…" : "Send sign-in link"}
            </button>
          </form>
        )}
      </div>
    </PortalShell>
  );
}
