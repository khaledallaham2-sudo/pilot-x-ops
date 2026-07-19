import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { ArrowUpRight, ArrowDownRight, Plus, Sparkles, MessageSquare, UserPlus, Star, BookOpen, Zap, AlertTriangle } from "lucide-react";
import { CURRENT_USER, CONVO_VOLUME, CSAT_TREND, CHANNEL_MIX, ACTIVITY } from "@/lib/mock-data";
import { LineChart, Line, BarChart, Bar, PieChart, Pie, Cell, ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";

export const Route = createFileRoute("/app/")({
  head: () => ({ meta: [{ title: "Home — OpsPilot" }] }),
  component: Dashboard,
});

const ICONS: Record<string, any> = { sparkles: Sparkles, "user-plus": UserPlus, "message-square": MessageSquare, star: Star, "book-open": BookOpen, zap: Zap, "alert-triangle": AlertTriangle };
const KPIS = [
  { label: "Open Conversations", value: "128", delta: "+12%", up: true },
  { label: "Waiting for Reply", value: "18", delta: "-4%", up: false },
  { label: "AI Resolution Rate", value: "74%", delta: "+8%", up: true },
  { label: "Avg First Response", value: "2m 14s", delta: "-38%", up: true },
  { label: "CSAT", value: "4.7", delta: "+0.3", up: true },
  { label: "Open Tickets", value: "42", delta: "+3", up: false },
];

function Dashboard() {
  return (
    <AppShell title="Home" subtitle="Operations pulse" actions={<><Button variant="outline" size="sm">Last 7 days</Button><Button size="sm" className="gap-1"><Plus className="h-3.5 w-3.5" /> New</Button></>}>
      <div className="p-6 space-y-6 max-w-[1600px]">
        <div>
          <h2 className="font-display text-2xl font-semibold tracking-tight">Good morning, {CURRENT_USER.name.split(" ")[0]}.</h2>
          <p className="text-sm text-muted-foreground mt-1">Here's what's happening at Northstar Commerce today.</p>
        </div>

        {/* KPI grid */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          {KPIS.map((k) => (
            <div key={k.label} className="rounded-xl border border-border bg-surface p-4">
              <div className="text-[11px] text-muted-foreground uppercase tracking-wider">{k.label}</div>
              <div className="mt-2 font-display text-2xl font-semibold tracking-tight">{k.value}</div>
              <div className={`mt-1 text-[11px] flex items-center gap-1 ${k.up ? "text-success" : "text-warning"}`}>
                {k.up ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />} {k.delta} vs last week
              </div>
            </div>
          ))}
        </div>

        {/* Operations pulse */}
        <div className="rounded-xl border border-border bg-gradient-to-br from-primary/10 via-surface to-surface p-5">
          <div className="flex items-center gap-2 text-xs uppercase tracking-widest text-primary mb-3"><Sparkles className="h-3.5 w-3.5" /> Operations pulse</div>
          <div className="grid md:grid-cols-2 gap-x-8 gap-y-2 text-sm">
            <div>· <span className="text-muted-foreground">18 customers are currently waiting for a reply.</span></div>
            <div>· <span className="text-muted-foreground">AI resolved 74% of conversations today.</span></div>
            <div>· <span className="text-muted-foreground">Customer satisfaction increased 8% this week.</span></div>
            <div>· <span className="text-muted-foreground">3 high-priority tickets require attention.</span></div>
          </div>
        </div>

        {/* Charts */}
        <div className="grid lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 rounded-xl border border-border bg-surface p-5">
            <div className="flex items-center justify-between mb-4">
              <div><div className="text-sm font-medium">Conversation volume</div><div className="text-xs text-muted-foreground">AI vs human resolutions</div></div>
              <div className="flex items-center gap-3 text-[11px]">
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-chart-1" /> AI</span>
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-chart-2" /> Human</span>
              </div>
            </div>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={CONVO_VOLUME}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
                <YAxis tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
                <Tooltip contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }} />
                <Bar dataKey="ai" stackId="a" fill="var(--chart-1)" radius={[0, 0, 0, 0]} />
                <Bar dataKey="human" stackId="a" fill="var(--chart-2)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="rounded-xl border border-border bg-surface p-5">
            <div className="text-sm font-medium">Channel mix</div>
            <div className="text-xs text-muted-foreground mb-4">Last 7 days</div>
            <ResponsiveContainer width="100%" height={180}>
              <PieChart>
                <Pie data={CHANNEL_MIX} innerRadius={45} outerRadius={70} paddingAngle={2} dataKey="value">
                  {CHANNEL_MIX.map((_, i) => <Cell key={i} fill={`var(--chart-${i + 1})`} />)}
                </Pie>
                <Tooltip contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }} />
              </PieChart>
            </ResponsiveContainer>
            <div className="space-y-1.5 mt-2">
              {CHANNEL_MIX.map((c, i) => (
                <div key={c.name} className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full" style={{ background: `var(--chart-${i + 1})` }} />{c.name}</span>
                  <span className="text-muted-foreground">{c.value}%</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="grid lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 rounded-xl border border-border bg-surface p-5">
            <div className="text-sm font-medium">Customer satisfaction</div>
            <div className="text-xs text-muted-foreground mb-4">Rolling 7-day average</div>
            <ResponsiveContainer width="100%" height={200}>
              <LineChart data={CSAT_TREND}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
                <YAxis domain={[4, 5]} tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
                <Tooltip contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }} />
                <Line type="monotone" dataKey="csat" stroke="var(--chart-2)" strokeWidth={2} dot={{ fill: "var(--chart-2)", r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="rounded-xl border border-border bg-surface p-5">
            <div className="text-sm font-medium mb-3">Recent activity</div>
            <div className="space-y-3">
              {ACTIVITY.map((a, i) => {
                const Icon = ICONS[a.icon];
                return (
                  <div key={i} className="flex items-start gap-2.5">
                    <div className="h-7 w-7 rounded-md bg-accent flex items-center justify-center shrink-0"><Icon className="h-3.5 w-3.5 text-muted-foreground" /></div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[12px] leading-snug">{a.text}</div>
                      <div className="text-[10px] text-muted-foreground mt-0.5">{a.time}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
