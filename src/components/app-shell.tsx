import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Home, Inbox, Ticket, Users, Building2, Sparkles, BookOpen, Zap, BarChart3,
  CheckSquare, UsersRound, Globe, Puzzle, Settings, Search, Bell, HelpCircle,
  Sun, Moon, ChevronsUpDown, Activity, Loader2, Plus, LogOut, Check, Code2,
} from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Logo } from "./logo";
import { useTheme } from "@/lib/theme";
import { Button } from "@/components/ui/button";
import { CommandDialog, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem } from "@/components/ui/command";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useAuth, useCurrentOrg } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
import { initialsOf, relativeTime } from "@/lib/format";
import { toast } from "sonner";

const NAV = [
  { to: "/app", icon: Home, label: "Home", exact: true },
  { to: "/app/inbox", icon: Inbox, label: "Inbox" },
  { to: "/app/tickets", icon: Ticket, label: "Tickets" },
  { to: "/app/customers", icon: Users, label: "Customers" },
  { to: "/app/companies", icon: Building2, label: "Companies" },
  { to: "/app/ai-agents", icon: Sparkles, label: "AI Agents" },
  { to: "/app/playground", icon: Sparkles, label: "AI Playground" },
  { to: "/app/ai-operations", icon: Activity, label: "AI Operations" },

  { to: "/app/knowledge", icon: BookOpen, label: "Knowledge" },
  { to: "/app/automations", icon: Zap, label: "Automations" },
  { to: "/app/analytics", icon: BarChart3, label: "Analytics" },
  { to: "/app/tasks", icon: CheckSquare, label: "Tasks" },
  { to: "/app/team", icon: UsersRound, label: "Team" },
  { to: "/app/portal", icon: Globe, label: "Customer Portal" },
  { to: "/app/integrations", icon: Puzzle, label: "Integrations" },
  { to: "/app/developer", icon: Code2, label: "Developer" },
  { to: "/app/settings", icon: Settings, label: "Settings" },
] as const;

export function AppShell({ children, title, subtitle, actions }: { children: ReactNode; title?: string; subtitle?: string; actions?: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { theme, toggle } = useTheme();
  const { user, profile, signOut } = useAuth();
  const { orgs, membership, orgId, setOrgId } = useCurrentOrg();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [cmdOpen, setCmdOpen] = useState(false);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") { e.preventDefault(); setCmdOpen((o) => !o); }
    };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, []);

  const isActive = (to: string, exact?: boolean) => (exact ? pathname === to : pathname === to || pathname.startsWith(to + "/"));

  // Notification count for badge
  const { data: notifs } = useQuery({
    queryKey: ["notifications", orgId, user?.id],
    enabled: !!orgId && !!user,
    queryFn: async () => {
      const { data } = await supabase.from("notifications")
        .select("id, kind, title, body, link, is_read, created_at")
        .eq("organization_id", orgId!)
        .eq("user_id", user!.id)
        .order("created_at", { ascending: false })
        .limit(30);
      return data ?? [];
    },
  });
  const unread = (notifs ?? []).filter((n) => !n.is_read).length;

  // Sidebar counters
  const { data: counts } = useQuery({
    queryKey: ["sidebar-counts", orgId],
    enabled: !!orgId,
    queryFn: async () => {
      const [{ count: inboxCount }, { count: ticketCount }] = await Promise.all([
        supabase.from("conversations").select("id", { count: "exact", head: true }).eq("organization_id", orgId!).in("status", ["open", "pending"]),
        supabase.from("tickets").select("id", { count: "exact", head: true }).eq("organization_id", orgId!).in("status", ["open", "in_progress"]),
      ]);
      return { inbox: inboxCount ?? 0, tickets: ticketCount ?? 0 };
    },
  });

  async function markAllRead() {
    if (!orgId || !user) return;
    await supabase.from("notifications").update({ is_read: true })
      .eq("organization_id", orgId).eq("user_id", user.id).eq("is_read", false);
    qc.invalidateQueries({ queryKey: ["notifications", orgId, user.id] });
  }

  async function handleSignOut() {
    await qc.cancelQueries();
    qc.clear();
    await signOut();
    nav({ to: "/login", replace: true });
  }

  const orgInitials = initialsOf(membership?.organizations.name, "OP");

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background text-foreground">
      <aside className="w-[248px] shrink-0 border-r border-sidebar-border bg-sidebar flex flex-col">
        <div className="h-14 flex items-center px-4 border-b border-sidebar-border"><Logo /></div>
        <div className="px-3 py-3">
          <button
            onClick={() => setCmdOpen(true)}
            className="w-full flex items-center gap-2 h-9 px-2.5 rounded-md bg-sidebar-accent/60 hover:bg-sidebar-accent text-sm text-muted-foreground transition-colors"
          >
            <Search className="h-3.5 w-3.5" />
            <span>Search or jump to…</span>
            <kbd className="ml-auto text-[10px] font-mono bg-background/60 border border-sidebar-border px-1.5 py-0.5 rounded">⌘K</kbd>
          </button>
        </div>
        <nav className="flex-1 overflow-y-auto px-2 pb-3 space-y-0.5">
          {NAV.map((item) => {
            const active = isActive(item.to, "exact" in item ? item.exact : false);
            const badge = item.to === "/app/inbox" ? counts?.inbox : item.to === "/app/tickets" ? counts?.tickets : undefined;
            return (
              <Link key={item.to} to={item.to}
                className={`group flex items-center gap-2.5 h-8 px-2.5 rounded-md text-[13px] transition-colors ${
                  active ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-sidebar-foreground/75 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                }`}>
                <item.icon className={`h-4 w-4 ${active ? "text-primary" : ""}`} />
                <span className="flex-1">{item.label}</span>
                {badge ? (
                  <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${active ? "bg-primary/20 text-primary" : "bg-sidebar-accent/60 text-muted-foreground"}`}>{badge}</span>
                ) : null}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-sidebar-border p-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="w-full flex items-center gap-2.5 p-2 rounded-md hover:bg-sidebar-accent/50 transition-colors">
                <div className="h-7 w-7 rounded-md bg-gradient-to-br from-chart-4 to-primary flex items-center justify-center text-[11px] font-semibold text-primary-foreground">{orgInitials}</div>
                <div className="flex-1 text-left overflow-hidden">
                  <div className="text-[13px] font-medium truncate">{membership?.organizations.name ?? "Loading…"}</div>
                  <div className="text-[11px] text-muted-foreground truncate capitalize">{membership?.role ?? ""}{membership?.organizations?.plan ? ` · ${membership.organizations.plan}` : ""}</div>
                </div>
                <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64">
              <DropdownMenuLabel className="text-xs text-muted-foreground">Workspaces</DropdownMenuLabel>
              {orgs.map((o) => (
                <DropdownMenuItem key={o.organization_id} onClick={() => { setOrgId(o.organization_id); qc.invalidateQueries(); toast.success(`Switched to ${o.organizations.name}`); }}>
                  <div className="h-6 w-6 rounded bg-gradient-to-br from-chart-4 to-primary mr-2 flex items-center justify-center text-[10px] font-semibold text-primary-foreground">{initialsOf(o.organizations.name)}</div>
                  <span className="flex-1 truncate">{o.organizations.name}</span>
                  {o.organization_id === orgId && <Check className="h-3.5 w-3.5 text-primary" />}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => nav({ to: "/onboarding" })}><Plus className="h-3.5 w-3.5 mr-2" /> Create workspace</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 shrink-0 border-b border-border flex items-center gap-3 px-6">
          <div className="flex-1 min-w-0">
            {title && <h1 className="text-[15px] font-semibold tracking-tight truncate">{title}</h1>}
            {subtitle && <p className="text-xs text-muted-foreground truncate">{subtitle}</p>}
          </div>
          <div className="flex items-center gap-1.5">
            {actions}
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={toggle}>
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8 relative">
                  <Bell className="h-4 w-4" />
                  {unread > 0 && <span className="absolute top-1.5 right-1.5 h-1.5 w-1.5 bg-primary rounded-full" />}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-80 p-0">
                <div className="p-3 border-b border-border flex items-center justify-between">
                  <span className="text-sm font-medium">Notifications</span>
                  <button onClick={markAllRead} className="text-xs text-muted-foreground hover:text-foreground">Mark all read</button>
                </div>
                <div className="max-h-96 overflow-y-auto">
                  {(notifs ?? []).length === 0 && <div className="p-6 text-center text-xs text-muted-foreground">No notifications yet</div>}
                  {(notifs ?? []).map((n) => (
                    <div key={n.id} className="p-3 border-b border-border last:border-0 hover:bg-accent/30 cursor-pointer">
                      <div className="flex items-start gap-2">
                        {!n.is_read && <div className="h-1.5 w-1.5 rounded-full bg-primary mt-1.5" />}
                        <div className="flex-1">
                          <p className="text-[13px] leading-snug">{n.title}</p>
                          {n.body && <p className="text-[12px] text-muted-foreground mt-0.5">{n.body}</p>}
                          <p className="text-[11px] text-muted-foreground mt-0.5">{relativeTime(n.created_at)}</p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </PopoverContent>
            </Popover>
            <Button variant="ghost" size="icon" className="h-8 w-8"><HelpCircle className="h-4 w-4" /></Button>
            <div className="w-px h-6 bg-border mx-1" />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="h-8 w-8 rounded-full bg-gradient-to-br from-primary to-chart-4 flex items-center justify-center text-[11px] font-semibold text-primary-foreground">
                  {initialsOf(profile?.full_name ?? profile?.email, "??")}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>
                  <div className="text-sm font-medium">{profile?.full_name ?? "You"}</div>
                  <div className="text-xs text-muted-foreground font-normal">{profile?.email}</div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => nav({ to: "/app/settings" })}>Settings</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleSignOut}><LogOut className="h-3.5 w-3.5 mr-2" /> Sign out</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <main className="flex-1 overflow-y-auto">{children}</main>
      </div>

      <CommandPalette open={cmdOpen} onOpenChange={setCmdOpen} />
    </div>
  );
}

function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const nav = useNavigate();
  const { orgId } = useCurrentOrg();
  const [q, setQ] = useState("");

  const { data: results } = useQuery({
    queryKey: ["cmdk", orgId, q],
    enabled: !!orgId && q.length > 0,
    queryFn: async () => {
      const { escapePostgrestContainsValue } = await import("@/lib/postgrest-escape");
      const like = escapePostgrestContainsValue(q);
      const [c, co, cv, t] = await Promise.all([
        supabase.from("customers").select("id, full_name, email").eq("organization_id", orgId!).or(`full_name.ilike.${like},email.ilike.${like}`).limit(5),
        supabase.from("companies").select("id, name, domain").eq("organization_id", orgId!).ilike("name", `%${q}%`).limit(5),
        supabase.from("conversations").select("id, subject, last_message_preview").eq("organization_id", orgId!).or(`subject.ilike.${like},last_message_preview.ilike.${like}`).limit(5),
        supabase.from("tickets").select("id, title, number").eq("organization_id", orgId!).ilike("title", `%${q}%`).limit(5),
      ]);
      return {
        customers: c.data ?? [],
        companies: co.data ?? [],
        conversations: cv.data ?? [],
        tickets: t.data ?? [],
      };
    },
  });

  const go = (to: string) => { onOpenChange(false); setQ(""); nav({ to }); };

  const goItems = useMemo(() => ([
    { label: "Go to Home", to: "/app", icon: Home },
    { label: "Go to Inbox", to: "/app/inbox", icon: Inbox },
    { label: "Go to Tickets", to: "/app/tickets", icon: Ticket },
    { label: "Go to Customers", to: "/app/customers", icon: Users },
    { label: "Go to Companies", to: "/app/companies", icon: Building2 },
    { label: "Go to Analytics", to: "/app/analytics", icon: BarChart3 },
    { label: "Go to Settings", to: "/app/settings", icon: Settings },
  ]), []);

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput placeholder="Search customers, tickets, conversations…" value={q} onValueChange={setQ} />
      <CommandList>
        <CommandEmpty>No results.</CommandEmpty>
        {q.length > 0 && results?.customers.length ? (
          <CommandGroup heading="Customers">
            {results.customers.map((c) => (
              <CommandItem key={c.id} onSelect={() => go(`/app/customers?id=${c.id}`)}>
                <Users className="mr-2 h-4 w-4" /> {c.full_name} <span className="ml-2 text-xs text-muted-foreground">{c.email}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}
        {q.length > 0 && results?.conversations.length ? (
          <CommandGroup heading="Conversations">
            {results.conversations.map((c) => (
              <CommandItem key={c.id} onSelect={() => go(`/app/inbox?c=${c.id}`)}>
                <Inbox className="mr-2 h-4 w-4" /> {c.subject ?? "(no subject)"}
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}
        {q.length > 0 && results?.tickets.length ? (
          <CommandGroup heading="Tickets">
            {results.tickets.map((t) => (
              <CommandItem key={t.id} onSelect={() => go(`/app/tickets`)}>
                <Ticket className="mr-2 h-4 w-4" /> #{t.number} {t.title}
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}
        {q.length > 0 && results?.companies.length ? (
          <CommandGroup heading="Companies">
            {results.companies.map((c) => (
              <CommandItem key={c.id} onSelect={() => go(`/app/companies`)}>
                <Building2 className="mr-2 h-4 w-4" /> {c.name}
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}
        <CommandGroup heading="Navigate">
          {goItems.map((g) => (
            <CommandItem key={g.to} onSelect={() => go(g.to)}>
              <g.icon className="mr-2 h-4 w-4" /> {g.label}
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}

export function LoadingPanel() {
  return (
    <div className="flex-1 flex items-center justify-center">
      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
    </div>
  );
}

export function EmptyState({ icon: Icon, title, body, action }: { icon: typeof Inbox; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex-1 flex items-center justify-center p-12 text-center">
      <div>
        <div className="mx-auto h-12 w-12 rounded-xl bg-muted/40 flex items-center justify-center mb-4"><Icon className="h-6 w-6 text-muted-foreground" /></div>
        <div className="text-sm font-medium">{title}</div>
        {body && <div className="text-xs text-muted-foreground mt-1 max-w-xs">{body}</div>}
        {action && <div className="mt-4">{action}</div>}
      </div>
    </div>
  );
}
