import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PortalShell, type PortalBranding } from "@/components/portal/portal-chrome";

export const Route = createFileRoute("/portal/$slug/new")({
  ssr: false,
  head: () => ({ meta: [{ title: "New request" }, { name: "robots", content: "noindex,nofollow" }] }),
  component: NewRequest,
});

function NewRequest() {
  const { slug } = Route.useParams();
  const navigate = useNavigate();
  const [branding, setBranding] = useState<PortalBranding | null>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [priority, setPriority] = useState<"low" | "normal" | "high" | "urgent">("normal");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const p = await fetch(`/api/public/portal/resolve?slug=${encodeURIComponent(slug)}`).then((r) => r.json());
      if (!("error" in p)) setBranding({ ...p.portal, slug });
      const me = await fetch(`/api/public/portal/me?slug=${encodeURIComponent(slug)}`, { credentials: "include" }).then((r) => r.json());
      if (!me.authenticated) navigate({ to: "/portal/$slug/login", params: { slug }, replace: true });
    })();
  }, [slug, navigate]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr(null);
    const r = await fetch(`/api/public/portal/support-request`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ slug, subject: subject.trim(), body: body.trim(), priority }),
    });
    setBusy(false);
    if (r.status === 401) { navigate({ to: "/portal/$slug/login", params: { slug }, replace: true }); return; }
    if (r.status === 429) { setErr("You've submitted too many requests recently. Please try again later."); return; }
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) { setErr("Could not create the request."); return; }
    navigate({ to: "/portal/$slug/conversations/$id", params: { slug, id: j.conversationId }, replace: true });
  }

  if (!branding) return <div className="min-h-screen grid place-items-center text-sm text-slate-500">Loading…</div>;
  const brand = branding.brand_color ?? "#6366F1";

  return (
    <PortalShell branding={branding}>
      <div className="max-w-2xl mx-auto px-6 py-10">
        <h1 className="text-2xl font-semibold text-slate-900">New support request</h1>
        <p className="text-sm text-slate-500 mt-1">Tell us what's happening and we'll get back to you.</p>
        <form onSubmit={submit} className="mt-6 space-y-4">
          <div>
            <label className="text-xs font-medium text-slate-700">Subject</label>
            <input value={subject} onChange={(e) => setSubject(e.target.value)} required minLength={3} maxLength={200} className="mt-1 w-full h-11 px-3 rounded-md border border-slate-200 bg-white text-sm outline-none focus:border-slate-400" />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-700">Priority</label>
            <select value={priority} onChange={(e) => setPriority(e.target.value as never)} className="mt-1 w-full h-11 px-3 rounded-md border border-slate-200 bg-white text-sm">
              <option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-medium text-slate-700">Describe your issue</label>
            <textarea value={body} onChange={(e) => setBody(e.target.value)} required minLength={3} maxLength={8000} rows={8} className="mt-1 w-full p-3 rounded-md border border-slate-200 bg-white text-sm outline-none focus:border-slate-400" />
          </div>
          <div className="p-3 rounded-md bg-slate-50 text-xs text-slate-500">Attachments aren't supported yet. Please paste any relevant links or context in the description.</div>
          {err && <div className="text-sm text-red-600">{err}</div>}
          <div className="flex justify-end">
            <button disabled={busy} type="submit" className="px-4 py-2 rounded-md text-white text-sm font-medium disabled:opacity-50" style={{ background: brand }}>
              {busy ? "Submitting…" : "Submit request"}
            </button>
          </div>
        </form>
      </div>
    </PortalShell>
  );
}
