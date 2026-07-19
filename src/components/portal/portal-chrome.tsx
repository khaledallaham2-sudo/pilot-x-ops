import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

export type PortalBranding = {
  organization_name: string;
  portal_name: string | null;
  brand_color: string | null;
  logo_url: string | null;
  welcome_message: string | null;
  slug: string;
};

export function PortalHeader({ branding, right }: { branding: PortalBranding; right?: ReactNode }) {
  const name = branding.portal_name || branding.organization_name;
  return (
    <header className="border-b border-slate-200 bg-white/80 backdrop-blur sticky top-0 z-30">
      <div className="max-w-6xl mx-auto px-6 h-16 flex items-center gap-4">
        <Link to="/portal/$slug" params={{ slug: branding.slug }} className="flex items-center gap-3 group">
          {branding.logo_url ? (
            <img src={branding.logo_url} alt="" className="h-8 w-8 rounded-lg object-cover" />
          ) : (
            <div className="h-8 w-8 rounded-lg" style={{ background: branding.brand_color ?? "#6366F1" }} />
          )}
          <span className="font-semibold text-slate-900 group-hover:text-slate-700">{name}</span>
        </Link>
        <nav className="ml-6 hidden sm:flex items-center gap-5 text-sm text-slate-600">
          <Link to="/portal/$slug/kb" params={{ slug: branding.slug }} className="hover:text-slate-900">Knowledge</Link>
          <Link to="/portal/$slug/account" params={{ slug: branding.slug }} className="hover:text-slate-900">My support</Link>
        </nav>
        <div className="ml-auto flex items-center gap-3">{right}</div>
      </div>
    </header>
  );
}

export function PortalFooter({ branding }: { branding: PortalBranding }) {
  return (
    <footer className="mt-16 border-t border-slate-200 bg-white">
      <div className="max-w-6xl mx-auto px-6 py-8 flex items-center justify-between text-xs text-slate-500">
        <span>© {new Date().getFullYear()} {branding.organization_name}</span>
        <span>Powered by OpsPilot</span>
      </div>
    </footer>
  );
}

export function PortalShell({ branding, children, right }: { branding: PortalBranding; children: ReactNode; right?: ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900" style={{ ["--portal-brand" as never]: branding.brand_color ?? "#6366F1" }}>
      <PortalHeader branding={branding} right={right} />
      <main>{children}</main>
      <PortalFooter branding={branding} />
    </div>
  );
}
