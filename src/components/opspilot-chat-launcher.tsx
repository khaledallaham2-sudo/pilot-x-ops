// Floating chat launcher shown on OpsPilot's public marketing pages.
// Loads the same /widget/embed iframe used by customer sites, pointed at
// the OpsPilot HQ workspace (public_key = "opspilot_hq_public"). AI first;
// hands off to the human team on escalation triggers.
import { useEffect, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { MessageCircle, X } from "lucide-react";

const WIDGET_KEY = "opspilot_hq_public";

// Route path prefixes where the launcher should NOT show (the app itself,
// the widget iframe, customer portal, auth screens are their own worlds).
const HIDE_ON = ["/app", "/admin", "/portal", "/widget", "/onboarding"];

export function OpsPilotChatLauncher() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  // Iframe stays mounted (hidden) once opened so the conversation persists
  // while the visitor browses the site.
  useEffect(() => {
    if (open) setMounted(true);
  }, [open]);

  // Listen for close events posted from inside the iframe.
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e?.data?.type === "opspilot:close") setOpen(false);
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);

  if (HIDE_ON.some((p) => pathname === p || pathname.startsWith(p + "/"))) {
    return null;
  }

  const iframeSrc = `/widget/embed?key=${encodeURIComponent(WIDGET_KEY)}&pageUrl=${encodeURIComponent(
    typeof window !== "undefined" ? window.location.href : "",
  )}`;

  return (
    <>
      {/* Chat panel */}
      <div
        aria-hidden={!open}
        className={`fixed bottom-24 right-5 z-[60] w-[380px] max-w-[calc(100vw-1.5rem)] h-[560px] max-h-[calc(100vh-8rem)] origin-bottom-right transition-all duration-200 ${
          open
            ? "opacity-100 scale-100 pointer-events-auto"
            : "opacity-0 scale-95 pointer-events-none"
        }`}
      >
        <div className="h-full w-full rounded-2xl overflow-hidden shadow-2xl shadow-black/40 border border-border bg-background">
          {mounted && (
            <iframe
              title="Chat with OpsPilot"
              src={iframeSrc}
              className="h-full w-full border-0"
              allow="clipboard-write"
            />
          )}
        </div>
      </div>

      {/* Launcher button */}
      <button
        type="button"
        aria-label={open ? "Close chat" : "Chat with OpsPilot"}
        onClick={() => setOpen((v) => !v)}
        className="fixed bottom-5 right-5 z-[60] h-14 w-14 rounded-full bg-primary text-primary-foreground shadow-xl shadow-primary/30 flex items-center justify-center hover:scale-105 active:scale-95 transition-transform"
      >
        {open ? <X className="h-5 w-5" /> : <MessageCircle className="h-6 w-6" />}
      </button>
    </>
  );
}
