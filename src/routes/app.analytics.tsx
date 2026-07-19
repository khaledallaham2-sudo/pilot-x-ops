import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { CONVO_VOLUME, CSAT_TREND } from "@/lib/mock-data";
import { AreaChart, Area, LineChart, Line, BarChart, Bar, ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import { Sparkles, TrendingUp, TrendingDown } from "lucide-react";

export const Route = createFileRoute("/app/analytics")({
  head: () => ({ meta: [{ title: "Analytics — OpsPilot" }] }),
  component: Analytics,
});

function Analytics() {
  return (
    <AppShell title="Analytics" subtitle="Last 7 days · Compared to previous week"
      actions={<><Button variant="outline" size="sm">Filters</Button><Button variant="outline" size="sm">Last 7 days</Button></>}>
      <div className="p-6 max-w-[1600px] space-y-6">
        <div className="rounded-xl border border-border bg-gradient-to-br from-primary/10 via-surface to-surface p-5">
          <div className="flex items-center gap-2 text-xs uppercase tracking-widest text-primary mb-3"><Sparkles className="h-3.5 w-3.5" /> AI insights</div>
          <div className="grid md:grid-cols-3 gap-4">
            <div className="text-sm"><span className="text-success flex items-center gap-1 text-xs mb-1"><TrendingUp className="h-3 w-3" /> +12%</span>AI resolution rate increased vs. last month.</div>
            <div className="text-sm"><span className="text-warning flex items-center gap-1 text-xs mb-1"><TrendingDown className="h-3 w-3" /> Slower</span>Email conversations take 34% longer to resolve than chat.</div>
            <div className="text-sm"><span className="text-info flex items-center gap-1 text-xs mb-1">Pattern</span>Most escalations are billing-related — consider new knowledge.</div>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { l: "Conversations", v: "1,842", d: "+18%" },
            { l: "First response time", v: "2m 14s", d: "-38%" },
            { l: "Resolution time", v: "1h 42m", d: "-12%" },
            { l: "AI resolution rate", v: "74%", d: "+8%" },
          ].map((k) => (
            <div key={k.l} className="rounded-xl border border-border bg-surface p-4">
              <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{k.l}</div>
              <div className="mt-1 font-display text-2xl font-semibold">{k.v}</div>
              <div className="text-[11px] text-success mt-0.5">{k.d}</div>
            </div>
          ))}
        </div>

        <div className="grid lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-border bg-surface p-5">
            <div className="text-sm font-medium">Conversation volume</div>
            <div className="text-xs text-muted-foreground mb-4">Stacked AI vs human</div>
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={CONVO_VOLUME}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
                <YAxis tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
                <Tooltip contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }} />
                <Bar dataKey="ai" stackId="a" fill="var(--chart-1)" />
                <Bar dataKey="human" stackId="a" fill="var(--chart-2)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="rounded-xl border border-border bg-surface p-5">
            <div className="text-sm font-medium">CSAT trend</div>
            <div className="text-xs text-muted-foreground mb-4">Daily average</div>
            <ResponsiveContainer width="100%" height={240}>
              <AreaChart data={CSAT_TREND}>
                <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--chart-2)" stopOpacity={0.3} /><stop offset="100%" stopColor="var(--chart-2)" stopOpacity={0} /></linearGradient></defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
                <YAxis domain={[4, 5]} tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
                <Tooltip contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }} />
                <Area type="monotone" dataKey="csat" stroke="var(--chart-2)" strokeWidth={2} fill="url(#g)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-surface p-5">
          <div className="text-sm font-medium mb-4">Team performance</div>
          <ResponsiveContainer width="100%" height={200}>
            <LineChart data={CONVO_VOLUME}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
              <YAxis tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
              <Tooltip contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }} />
              <Line type="monotone" dataKey="human" stroke="var(--chart-3)" strokeWidth={2} />
              <Line type="monotone" dataKey="ai" stroke="var(--chart-4)" strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </AppShell>
  );
}
