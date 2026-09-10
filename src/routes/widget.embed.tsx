// The iframe UI mounted by /api/public/widget.js. Renders a minimal branded chat.
import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type Msg = { id: string; role: "visitor" | "ai" | "agent" | "system"; body: string; author?: string | null; at: string };
type WidgetInfo = {
  brandColor?: string | null;
  logoUrl?: string | null;
  launcherPosition?: string | null;
  welcomeTitle?: string | null;
  welcomeMessage?: string | null;
  offlineMessage?: string | null;
  requireName?: boolean;
  requireEmail?: boolean;
  csatEnabled?: boolean;
};

export const Route = createFileRoute("/widget/embed")({
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow" }] }),
  component: WidgetEmbed,
});

function readParam(key: string): string {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get(key) ?? "";
}

function parentOrigin(): string {
  try { return new URL(readParam("parentOrigin") || document.referrer).origin; } catch { return window.location.origin; }
}

// Bootstrap from the parent so allowlisting sees the embedding site's Origin.
// Tokens travel in postMessage/headers, never in iframe or polling URLs.
async function requestSession(publicKey: string, visitor?: { name?: string; email?: string }): Promise<{ ok: boolean; data: any }> {
  if (window.parent === window) {
    const res = await fetch("/api/public/chat/session", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ publicKey, visitor }),
    });
    return { ok: res.ok, data: await res.json() };
  }
  return new Promise((resolve, reject) => {
    const requestId = crypto.randomUUID();
    const origin = parentOrigin();
    const cleanup = () => { clearTimeout(timer); window.removeEventListener("message", receive); };
    const receive = (event: MessageEvent) => {
      if (event.source !== window.parent || event.origin !== origin ||
          event.data?.type !== "opspilot:session-result" || event.data.requestId !== requestId) return;
      cleanup();
      resolve({ ok: event.data.ok === true, data: event.data.data });
    };
    const timer = window.setTimeout(() => { cleanup(); reject(new Error("Chat connection timed out")); }, 15_000);
    window.addEventListener("message", receive);
    window.parent.postMessage({ type: "opspilot:session", requestId, visitor }, origin);
  });
}

function WidgetEmbed() {
  const [publicKey] = useState(() => readParam("key"));

  const [phase, setPhase] = useState<"loading" | "gate" | "chat" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [widget, setWidget] = useState<WidgetInfo | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [draft, setDraft] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const sinceRef = useRef<string | null>(null);

  const brand = widget?.brandColor || "#0f172a";

  const bootstrap = useCallback(async (visitor?: { name?: string; email?: string }) => {
    setPhase("loading");
    try {
      const { ok, data: json } = await requestSession(publicKey, visitor);
      if (!ok) { setError(json.error || "Could not start chat"); setPhase("error"); return; }
      setWidget(json.widget as WidgetInfo);
      setToken(json.token ?? null);
      window.parent?.postMessage({ type: "opspilot:token", token: json.token }, parentOrigin());
      setPhase("chat");
    } catch (e: any) {
      setError(e?.message || "Network error"); setPhase("error");
    }
  }, [publicKey]);

  // Initial: probe widget config with existing token or ask for gate first
  useEffect(() => {
    if (!publicKey) { setError("Missing widget key"); setPhase("error"); return; }
    (async () => {
      // Fetch widget config by attempting resume; if no token, do a HEAD via bootstrap without creating (send visitor={}).
      // Simpler: call bootstrap immediately — if a name/email is required we surface the gate afterward from widget config.
      const { ok, data: json } = await requestSession(publicKey);
      if (!ok) { setError(json.error || "Could not start chat"); setPhase("error"); return; }
      setWidget(json.widget as WidgetInfo);
      const needGate = (json.widget?.requireName || json.widget?.requireEmail) && !json.resumed;
      if (needGate) {
        // No session is allocated until the required identity fields are supplied.
        setToken(json.token ?? null);
        setPhase("gate");
      } else {
        setToken(json.token ?? null);
        window.parent?.postMessage({ type: "opspilot:token", token: json.token }, parentOrigin());
        setPhase("chat");
      }
    })().catch((e) => { setError(e?.message || "Network error"); setPhase("error"); });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Polling for new messages
  useEffect(() => {
    if (phase !== "chat" || !token) return;
    let alive = true;
    async function tick() {
      const url = new URL("/api/public/chat/messages", window.location.origin);
      if (sinceRef.current) url.searchParams.set("since", sinceRef.current);
      try {
        const res = await fetch(url.toString(), { headers: { "X-Widget-Token": token! } });
        const json = await res.json();
        if (!alive || !res.ok) return;
        const newMsgs: Msg[] = json.messages ?? [];
        if (newMsgs.length) {
          setMessages((prev) => {
            const seen = new Set(prev.map((m) => m.id));
            return [...prev, ...newMsgs.filter((m) => !seen.has(m.id))];
          });
          sinceRef.current = newMsgs[newMsgs.length - 1].at;
        }
      } catch { /* silent */ }
    }
    tick();
    const id = window.setInterval(tick, 3000);
    return () => { alive = false; window.clearInterval(id); };
  }, [phase, token]);

  useEffect(() => {
    if (scrollerRef.current) scrollerRef.current.scrollTop = scrollerRef.current.scrollHeight;
  }, [messages.length]);

  const send = useCallback(async () => {
    const body = draft.trim();
    if (!body || !token || sending) return;
    setSending(true);
    // Optimistic
    const tmpId = "tmp-" + crypto.randomUUID();
    const now = new Date().toISOString();
    setMessages((p) => [...p, { id: tmpId, role: "visitor", body, at: now }]);
    setDraft("");
    try {
      const res = await fetch("/api/public/chat/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, body }),
      });
      if (!res.ok) {
        setMessages((p) => p.map((m) => m.id === tmpId ? { ...m, body: m.body + "  (failed)" } : m));
      }
    } catch { /* noop */ } finally { setSending(false); }
  }, [draft, token, sending]);

  const gateSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    if (widget?.requireName && !name.trim()) return;
    if (widget?.requireEmail && !/^[^@]+@[^@]+\.[^@]+$/.test(email)) return;
    await bootstrap({ name: name.trim() || undefined, email: email.trim() || undefined });
  }, [bootstrap, name, email, widget]);

  const styles = useMemo(() => ({
    root: { fontFamily: "-apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif", height: "100vh", display: "flex", flexDirection: "column" as const, background: "#fff", color: "#0f172a" },
    header: { background: brand, color: "#fff", padding: "16px 18px", display: "flex", alignItems: "center", justifyContent: "space-between" },
    title: { fontSize: 15, fontWeight: 600, lineHeight: 1.2 },
    subtitle: { fontSize: 12, opacity: 0.85, marginTop: 2 },
    close: { background: "transparent", border: 0, color: "#fff", cursor: "pointer", fontSize: 20, opacity: 0.85 },
    scroller: { flex: 1, overflowY: "auto" as const, padding: "16px", background: "#f8fafc" },
    bubble: (role: Msg["role"]) => ({
      maxWidth: "80%",
      padding: "10px 12px",
      borderRadius: 14,
      marginBottom: 8,
      fontSize: 14,
      lineHeight: 1.45,
      wordBreak: "break-word" as const,
      whiteSpace: "pre-wrap" as const,
      ...(role === "visitor"
        ? { background: brand, color: "#fff", marginLeft: "auto", borderBottomRightRadius: 4 }
        : role === "system"
        ? { background: "transparent", color: "#64748b", fontSize: 12, textAlign: "center" as const, margin: "8px auto" }
        : { background: "#fff", color: "#0f172a", border: "1px solid #e2e8f0", borderBottomLeftRadius: 4 }),
    }),
    author: { fontSize: 11, color: "#64748b", marginBottom: 4 },
    composer: { borderTop: "1px solid #e2e8f0", padding: 12, background: "#fff", display: "flex", gap: 8 },
    input: { flex: 1, resize: "none" as const, border: "1px solid #e2e8f0", borderRadius: 10, padding: "10px 12px", fontSize: 14, fontFamily: "inherit", outline: "none", maxHeight: 120 },
    send: { background: brand, color: "#fff", border: 0, borderRadius: 10, padding: "0 14px", fontWeight: 600, cursor: "pointer", opacity: draft.trim() ? 1 : 0.5 },
    gate: { padding: 20, display: "flex", flexDirection: "column" as const, gap: 12, flex: 1, justifyContent: "center" },
    field: { display: "flex", flexDirection: "column" as const, gap: 4 },
    label: { fontSize: 12, color: "#475569", fontWeight: 500 },
    text: { border: "1px solid #e2e8f0", borderRadius: 10, padding: "10px 12px", fontSize: 14, outline: "none" },
    btn: { background: brand, color: "#fff", border: 0, borderRadius: 10, padding: "10px 14px", fontWeight: 600, cursor: "pointer", fontSize: 14 },
  }), [brand, draft]);

  if (phase === "loading") {
    return <div style={{ ...styles.root, alignItems: "center", justifyContent: "center" }}>Loading…</div>;
  }
  if (phase === "error") {
    return <div style={{ ...styles.root, padding: 24, textAlign: "center", justifyContent: "center" }}>{error ?? "Chat unavailable"}</div>;
  }

  const header = (
    <div style={styles.header}>
      <div>
        <div style={styles.title}>{widget?.welcomeTitle || "How can we help?"}</div>
        <div style={styles.subtitle}>{widget?.welcomeMessage || "We usually reply in a few minutes."}</div>
      </div>
      <button style={styles.close} onClick={() => window.parent?.postMessage({ type: "opspilot:close" }, parentOrigin())} aria-label="Close">×</button>
    </div>
  );

  if (phase === "gate") {
    return (
      <div style={styles.root}>
        {header}
        <form style={styles.gate} onSubmit={gateSubmit}>
          {widget?.requireName && (
            <label style={styles.field}>
              <span style={styles.label}>Your name</span>
              <input style={styles.text} value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
            </label>
          )}
          {widget?.requireEmail && (
            <label style={styles.field}>
              <span style={styles.label}>Email</span>
              <input style={styles.text} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </label>
          )}
          <button style={styles.btn} type="submit">Start chat</button>
        </form>
      </div>
    );
  }

  return (
    <div style={styles.root}>
      {header}
      <div style={styles.scroller} ref={scrollerRef}>
        {messages.length === 0 && (
          <div style={{ color: "#64748b", fontSize: 13, textAlign: "center", padding: "24px 8px" }}>
            {widget?.welcomeMessage || "Send us a message — we'll get right back to you."}
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} style={{ display: "flex", flexDirection: "column" }}>
            {m.role !== "visitor" && m.role !== "system" && m.author && (
              <div style={styles.author}>{m.author}</div>
            )}
            <div style={styles.bubble(m.role)}>{m.body}</div>
          </div>
        ))}
      </div>
      <div style={styles.composer}>
        <textarea
          style={styles.input}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
          placeholder="Type a message…"
          rows={1}
          maxLength={4000}
        />
        <button style={styles.send} disabled={!draft.trim() || sending} onClick={send}>
          {sending ? "…" : "Send"}
        </button>
      </div>
    </div>
  );
}
