import { createFileRoute, Link, Outlet, useRouterState } from "@tanstack/react-router";
import { Code2, KeyRound, Webhook, Send, FileText, Workflow, LayoutDashboard, TerminalSquare } from "lucide-react";
import type { ComponentType } from "react";

export const Route = createFileRoute("/app/developer")({
  head: () => ({
    meta: [
      { title: "Developer · OpsPilot" },
      { name: "description", content: "API keys, webhooks, delivery logs, API documentation, and n8n orchestration." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: DeveloperLayout,
});

const SECTIONS: readonly { to: string; label: string; icon: ComponentType<{ className?: string }>; exact?: boolean }[] = [
  { to: "/app/developer",             label: "Overview",           icon: LayoutDashboard, exact: true },
  { to: "/app/developer/api-keys",    label: "API Keys",           icon: KeyRound },
  { to: "/app/developer/webhooks",    label: "Webhooks",           icon: Webhook },
  { to: "/app/developer/deliveries",  label: "Delivery Log",       icon: Send },
  { to: "/app/developer/docs",        label: "API Documentation",  icon: FileText },
  { to: "/app/developer/n8n",         label: "n8n",                icon: Workflow },
  { to: "/app/developer/playground",  label: "API Playground",     icon: TerminalSquare },
];

function DeveloperLayout() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isActive = (to: string, exact?: boolean) => (exact ? pathname === to : pathname === to || pathname.startsWith(to + "/"));
  return (
    <div className="flex h-full min-h-0 w-full">
      <aside className="w-[220px] shrink-0 border-r border-border bg-card/40">
        <div className="px-4 py-4 flex items-center gap-2 border-b border-border">
          <Code2 className="h-4 w-4 text-primary" />
          <span className="text-[13px] font-semibold tracking-tight">Developer</span>
        </div>
        <nav className="p-2 space-y-0.5">
          {SECTIONS.map((s) => {
            const active = isActive(s.to, s.exact);
            const Icon = s.icon;
            return (
              <Link key={s.to} to={s.to}
                className={`flex items-center gap-2.5 h-8 px-2.5 rounded-md text-[13px] transition-colors ${
                  active ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
                }`}>
                <Icon className={`h-3.5 w-3.5 ${active ? "text-primary" : ""}`} />
                <span>{s.label}</span>
              </Link>
            );
          })}
        </nav>
      </aside>
      <div className="flex-1 min-w-0 overflow-y-auto">
        <Outlet />
      </div>
    </div>
  );
}
