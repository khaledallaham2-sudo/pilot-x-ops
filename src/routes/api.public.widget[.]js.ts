// GET /api/public/widget.js — self-contained IIFE loader
// Usage on host site:
//   <script src="https://<app>/api/public/widget.js" data-opspilot-key="pk_..." defer></script>
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/widget.js")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, OPTIONS",
        },
      }),
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const origin = `${url.protocol}//${url.host}`;
        const script = buildScript(origin);
        return new Response(script, {
          headers: {
            "Content-Type": "application/javascript; charset=utf-8",
            "Cache-Control": "public, max-age=300",
            "Access-Control-Allow-Origin": "*",
          },
        });
      },
    },
  },
});

function buildScript(origin: string): string {
  // JSON.stringify guarantees safe string embedding
  const ORIGIN = JSON.stringify(origin);
  return `/* OpsPilot chat widget loader */
(function () {
  if (window.__opspilotLoaded) return;
  window.__opspilotLoaded = true;
  var script = document.currentScript;
  var key = script && script.getAttribute("data-opspilot-key");
  if (!key) { console.warn("[OpsPilot] missing data-opspilot-key"); return; }
  var origin = ${ORIGIN};

  var storageKey = "opspilot.token." + key;
  var css = "position:fixed;bottom:20px;right:20px;z-index:2147483000;";
  var iframe = document.createElement("iframe");
  iframe.title = "Chat with support";
  iframe.allow = "clipboard-write";
  iframe.style.cssText = css + "width:0;height:0;border:0;background:transparent;";
  var launcher = document.createElement("button");
  launcher.setAttribute("aria-label", "Open support chat");
  launcher.style.cssText = css + "width:56px;height:56px;border-radius:9999px;border:0;cursor:pointer;background:#0f172a;color:#fff;box-shadow:0 10px 30px rgba(0,0,0,.25);display:flex;align-items:center;justify-content:center;font:600 14px/1 -apple-system,Segoe UI,Roboto,sans-serif;";
  launcher.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';

  var open = false;
  function setOpen(next) {
    open = next;
    if (open) {
      iframe.style.width = "380px";
      iframe.style.height = "600px";
      iframe.style.maxWidth = "calc(100vw - 32px)";
      iframe.style.maxHeight = "calc(100vh - 100px)";
      iframe.style.border = "1px solid rgba(0,0,0,.08)";
      iframe.style.borderRadius = "16px";
      iframe.style.background = "#fff";
      iframe.style.boxShadow = "0 20px 60px rgba(0,0,0,.25)";
      launcher.style.display = "none";
      if (!iframe.src) {
        var u = origin + "/widget/embed?key=" + encodeURIComponent(key) +
          "&parentOrigin=" + encodeURIComponent(location.origin);
        iframe.src = u;
      }
    } else {
      iframe.style.width = "0"; iframe.style.height = "0"; iframe.style.border = "0"; iframe.style.background = "transparent"; iframe.style.boxShadow = "none";
      launcher.style.display = "flex";
    }
  }
  launcher.addEventListener("click", function () { setOpen(true); });

  window.addEventListener("message", function (e) {
    if (e.origin !== origin || e.source !== iframe.contentWindow) return;
    if (!e.data || typeof e.data !== "object") return;
    if (e.data.type === "opspilot:session" && typeof e.data.requestId === "string") {
      var requestId = e.data.requestId;
      var existingToken = "";
      try { existingToken = localStorage.getItem(storageKey) || ""; } catch (_) {}
      // Run on the embedding site so the browser supplies its actual Origin.
      fetch(origin + "/api/public/chat/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ publicKey: key, existingToken: existingToken || undefined,
          visitor: e.data.visitor, pageUrl: location.href, referrer: document.referrer || "" })
      }).then(async function (res) {
        var data = await res.json();
        iframe.contentWindow.postMessage({ type: "opspilot:session-result", requestId: requestId, ok: res.ok, data: data }, origin);
      }).catch(function () {
        iframe.contentWindow.postMessage({ type: "opspilot:session-result", requestId: requestId, ok: false, data: { error: "Could not start chat" } }, origin);
      });
    }
    if (e.data.type === "opspilot:close") setOpen(false);
    if (e.data.type === "opspilot:token" && typeof e.data.token === "string") {
      try { localStorage.setItem(storageKey, e.data.token); } catch (_) {}
    }
  });

  function mount() {
    document.body.appendChild(iframe);
    document.body.appendChild(launcher);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount); else mount();
})();
`;
}
