import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import {
  Home, Inbox, Ticket, Users, Building2, Sparkles, BookOpen, Zap, BarChart3,
  CheckSquare, UsersRound, Globe, Puzzle, Settings, Search, Bell, HelpCircle,
  Sun, Moon, ChevronsUpDown, Command as CommandIcon, Activity,
} from "lucide-react";
import { Logo } from "./logo";
import { useTheme } from "@/lib/theme";
import { Button } from "@/components/ui/button";
import { CommandDialog, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem } from "@/components/ui/command";
import { CURRENT_USER, ORG, NOTIFICATIONS } from "@/lib/mock-data";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Badge } from "@/components/ui/badge";

const NAV = [
  { to: "/app", icon: Home, label: "Home", exact: true },
  { to: "/app/inbox", icon: Inbox, label: "Inbox", badge: "18" },
  { to: "/app/tickets", icon: Ticket, label: "Tickets", badge: "7" },
  { to: "/app/customers", icon: Users, label: "Customers" },
  { to: "/app/companies", icon: Building2, label: "Companies" },
  { to: "/app/ai-agents", icon: Sparkles, label: "AI Agents" },
  { to: "/app/ai-operations", icon: Activity, label: "AI Operations" },
  { to: "/app/knowledge", icon: BookOpen, label: "Knowledge" },
  { to: "/app/automations", icon: Zap, label: "Automations" },
  { to: "/app/analytics", icon: BarChart3, label: "Analytics" },
  { to: "/app/tasks", icon: CheckSquare, label: "Tasks" },
  { to: "/app/team", icon: UsersRound, label: "Team" },
  { to: "/app/portal", icon: Globe, label: "Customer Portal" },
  { to: "/app/integrations", icon: Puzzle, label: "Integrations" },
  { to: "/app/settings", icon: Settings, label: "Settings" },
];

export function AppShell({ children, title, subtitle, actions }: { children: ReactNode; title?: string; subtitle?: string; actions?: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { theme, toggle } = useTheme();
  const [cmdOpen, setCmdOpen] = useState(false);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") { e.preventDefault(); setCmdOpen((o) => !o); }
    };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, []);

  const isActive = (to: string, exact?: boolean) => (exact ? pathname === to : pathname === to || pathname.startsWith(to + "/"));
  const unread = NOTIFICATIONS.filter((n) => n.unread).length;

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background text-foreground">
      {/* Sidebar */}
      <aside className="w-[248px] shrink-0 border-r border-sidebar-border bg-sidebar flex flex-col">
        <div className="h-14 flex items-center px-4 border-b border-sidebar-border">
          <Logo />
        </div>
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
            const active = isActive(item.to, item.exact);
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`group flex items-center gap-2.5 h-8 px-2.5 rounded-md text-[13px] transition-colors ${
                  active ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-sidebar-foreground/75 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                }`}
              >
                <item.icon className={`h-4 w-4 ${active ? "text-primary" : ""}`} />
                <span className="flex-1">{item.label}</span>
                {item.badge && (
                  <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${active ? "bg-primary/20 text-primary" : "bg-sidebar-accent/60 text-muted-foreground"}`}>{item.badge}</span>
                )}
              </Link>
            );
          })}
        </nav>
        {/* Workspace switcher */}
        <div className="border-t border-sidebar-border p-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="w-full flex items-center gap-2.5 p-2 rounded-md hover:bg-sidebar-accent/50 transition-colors">
                <div className="h-7 w-7 rounded-md bg-gradient-to-br from-chart-4 to-primary flex items-center justify-center text-[11px] font-semibold text-primary-foreground">NC</div>
                <div className="flex-1 text-left overflow-hidden">
                  <div className="text-[13px] font-medium truncate">{ORG.name}</div>
                  <div className="text-[11px] text-muted-foreground truncate">{ORG.plan} plan</div>
                </div>
                <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64">
              <DropdownMenuLabel className="text-xs text-muted-foreground">Workspaces</DropdownMenuLabel>
              <DropdownMenuItem>
                <div className="h-6 w-6 rounded bg-gradient-to-br from-chart-4 to-primary mr-2" />
                Northstar Commerce
              </DropdownMenuItem>
              <DropdownMenuItem>
                <div className="h-6 w-6 rounded bg-gradient-to-br from-chart-2 to-chart-5 mr-2" />
                Aurora Labs (Trial)
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem>Create workspace</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </aside>

      {/* Main */}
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
                  <button className="text-xs text-muted-foreground hover:text-foreground">Mark all read</button>
                </div>
                <div className="max-h-96 overflow-y-auto">
                  {NOTIFICATIONS.map((n) => (
                    <div key={n.id} className="p-3 border-b border-border last:border-0 hover:bg-accent/30 cursor-pointer">
                      <div className="flex items-start gap-2">
                        {n.unread && <div className="h-1.5 w-1.5 rounded-full bg-primary mt-1.5" />}
                        <div className="flex-1">
                          <p className="text-[13px] leading-snug">{n.text}</p>
                          <p className="text-[11px] text-muted-foreground mt-0.5">{n.time}</p>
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
                  {CURRENT_USER.initials}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>
                  <div className="text-sm font-medium">{CURRENT_USER.name}</div>
                  <div className="text-xs text-muted-foreground font-normal">{CURRENT_USER.email}</div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem>Account</DropdownMenuItem>
                <DropdownMenuItem>Preferences</DropdownMenuItem>
                <DropdownMenuItem>Keyboard shortcuts</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem><Link to="/admin">Super admin</Link></DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem><Link to="/login">Sign out</Link></DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <main className="flex-1 overflow-y-auto">{children}</main>
      </div>

      {/* Command palette */}
      <CommandDialog open={cmdOpen} onOpenChange={setCmdOpen}>
        <CommandInput placeholder="Search customers, tickets, conversations, navigate…" />
        <CommandList>
          <CommandEmpty>No results found.</CommandEmpty>
          <CommandGroup heading="Navigate">
            {NAV.slice(0, 8).map((n) => (
              <CommandItem key={n.to} onSelect={() => { setCmdOpen(false); window.location.href = n.to; }}>
                <n.icon className="mr-2 h-4 w-4" /> Go to {n.label}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading="Create">
            <CommandItem><Sparkles className="mr-2 h-4 w-4" /> New AI agent</CommandItem>
            <CommandItem><Ticket className="mr-2 h-4 w-4" /> New ticket</CommandItem>
            <CommandItem><Users className="mr-2 h-4 w-4" /> New customer</CommandItem>
            <CommandItem><Zap className="mr-2 h-4 w-4" /> New automation</CommandItem>
            <CommandItem><UsersRound className="mr-2 h-4 w-4" /> Invite teammate</CommandItem>
          </CommandGroup>
          <CommandGroup heading="Recent customers">
            <CommandItem>Elena Vasquez · Atlas Payments</CommandItem>
            <CommandItem>Amara Okafor · Brightloop Studio</CommandItem>
            <CommandItem>Henrik Solberg · Fjellgruppen</CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </div>
  );
}

// helper suppress unused import warning
export const _cmd = CommandIcon;
export const _badge = Badge;
