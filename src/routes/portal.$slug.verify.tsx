import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";

export const Route = createFileRoute("/portal/$slug/verify")({
  ssr: false,
  head: () => ({ meta: [{ title: "Signing in…" }, { name: "robots", content: "noindex,nofollow" }] }),
  validateSearch: (s: Record<string, unknown>) => ({
    token: typeof s.token === "string" ? s.token : "",
    next: typeof s.next === "string" ? s.next : "",
  }),
  component: VerifyMagicLink,
});

function VerifyMagicLink() {
  const { slug } = Route.useParams();
  const { token, next } = Route.useSearch();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      if (!token) { setError("Missing token."); return; }
      const r = await fetch(`/api/public/portal/magic-link/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug, token }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok || !data.ok) { setError(data.error === "invalid_or_expired" ? "This link is invalid or has expired." : "Sign-in failed."); return; }
      navigate({ to: next || data.redirect || `/portal/${slug}/account`, replace: true });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="min-h-screen grid place-items-center bg-slate-50">
      <div className="p-6 text-center">
        {error ? (
          <>
            <div className="text-lg font-semibold text-slate-900">Sign-in failed</div>
            <div className="text-sm text-slate-500 mt-2 max-w-sm">{error}</div>
            <a href={`/portal/${slug}/login`} className="mt-4 inline-block text-sm underline">Request a new link</a>
          </>
        ) : (
          <div className="text-sm text-slate-500">Signing you in…</div>
        )}
      </div>
    </div>
  );
}
