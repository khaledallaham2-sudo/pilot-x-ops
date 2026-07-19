import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { CONVERSATIONS, CONVERSATION_THREAD } from "@/lib/mock-data";
import { Sparkles, Paperclip, Smile, Send, MoreHorizontal, Star, Clock, Tag, UserPlus, ChevronDown, Bot } from "lucide-react";
import { useState } from "react";

export const Route = createFileRoute("/app/inbox")({
  head: () => ({ meta: [{ title: "Inbox — OpsPilot" }] }),
  component: Inbox,
});

const FOLDERS = [
  { label: "All", count: 128 },
  { label: "Unassigned", count: 14 },
  { label: "Assigned to me", count: 4 },
  { label: "AI handling", count: 46, ai: true },
  { label: "Waiting", count: 22 },
  { label: "Snoozed", count: 3 },
  { label: "Closed", count: 1204 },
  { label: "Priority", count: 8, priority: true },
];

function Inbox() {
  const [selected, setSelected] = useState(CONVERSATIONS[0].id);
  const active = CONVERSATIONS.find((c) => c.id === selected)!;

  return (
    <AppShell>
      <div className="grid grid-cols-[220px_360px_1fr_320px] h-full">
        {/* Folders */}
        <aside className="border-r border-border bg-sidebar/40 p-3 overflow-y-auto">
          <div className="text-[10px] uppercase tracking-widest text-muted-foreground px-2 mb-2">Views</div>
          {FOLDERS.map((f) => (
            <button key={f.label} className={`w-full flex items-center justify-between px-2 py-1.5 rounded-md text-[13px] hover:bg-accent/60 ${f.ai ? "text-primary" : ""}`}>
              <span className="flex items-center gap-2">
                {f.ai && <Sparkles className="h-3.5 w-3.5" />}
                {f.priority && <Star className="h-3.5 w-3.5 text-warning" />}
                {f.label}
              </span>
              <span className="text-[10px] text-muted-foreground">{f.count}</span>
            </button>
          ))}
          <div className="text-[10px] uppercase tracking-widest text-muted-foreground px-2 mt-4 mb-2">Teams</div>
          {["Customer Support", "Technical Support", "Billing"].map((t) => (
            <button key={t} className="w-full text-left px-2 py-1.5 rounded-md text-[13px] hover:bg-accent/60 text-muted-foreground">{t}</button>
          ))}
          <div className="text-[10px] uppercase tracking-widest text-muted-foreground px-2 mt-4 mb-2">Channels</div>
          {["Email", "Chat", "Portal"].map((t) => (
            <button key={t} className="w-full text-left px-2 py-1.5 rounded-md text-[13px] hover:bg-accent/60 text-muted-foreground">{t}</button>
          ))}
        </aside>

        {/* Conversation list */}
        <div className="border-r border-border overflow-y-auto">
          <div className="h-11 border-b border-border flex items-center px-3 gap-2">
            <div className="text-sm font-medium">All conversations</div>
            <div className="ml-auto flex items-center gap-1">
              <Button variant="ghost" size="sm" className="h-7 text-xs gap-1">Newest <ChevronDown className="h-3 w-3" /></Button>
            </div>
          </div>
          {CONVERSATIONS.map((c) => (
            <button key={c.id} onClick={() => setSelected(c.id)}
              className={`w-full text-left p-3 border-b border-border hover:bg-accent/30 ${selected === c.id ? "bg-accent/60" : ""}`}>
              <div className="flex items-center gap-2">
                <div className="h-7 w-7 rounded-full bg-gradient-to-br from-chart-4 to-primary text-[10px] flex items-center justify-center text-primary-foreground font-semibold">{c.initials}</div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <div className={`text-[13px] truncate ${c.unread ? "font-semibold" : ""}`}>{c.customer}</div>
                    {c.priority === "urgent" && <span className="h-1.5 w-1.5 rounded-full bg-destructive" />}
                    {c.priority === "high" && <span className="h-1.5 w-1.5 rounded-full bg-warning" />}
                  </div>
                  <div className="text-[10px] text-muted-foreground">{c.channel} · {c.assigned}</div>
                </div>
                <div className="text-[10px] text-muted-foreground shrink-0">{c.timestamp}</div>
              </div>
              <div className={`mt-1.5 text-[12px] line-clamp-2 ${c.unread ? "text-foreground" : "text-muted-foreground"}`}>{c.preview}</div>
              <div className="mt-1.5 flex items-center gap-1.5">
                {c.ai === "handling" && <span className="text-[9px] flex items-center gap-1 px-1.5 py-0.5 rounded bg-primary/15 text-primary"><Bot className="h-2.5 w-2.5" /> AI</span>}
                {c.ai === "escalated" && <span className="text-[9px] px-1.5 py-0.5 rounded bg-warning/15 text-warning">Escalated</span>}
                {c.sla === "at-risk" && <span className="text-[9px] px-1.5 py-0.5 rounded bg-warning/15 text-warning">SLA at risk</span>}
                {c.sla === "breached" && <span className="text-[9px] px-1.5 py-0.5 rounded bg-destructive/15 text-destructive">SLA breached</span>}
              </div>
            </button>
          ))}
        </div>

        {/* Active conversation */}
        <div className="flex flex-col overflow-hidden">
          <div className="h-11 border-b border-border flex items-center px-4 gap-2">
            <div className="text-sm font-medium">{active.customer}</div>
            <div className="text-xs text-muted-foreground">· {active.channel}</div>
            <div className="ml-auto flex items-center gap-1">
              <Button variant="ghost" size="sm" className="h-7 text-xs gap-1"><UserPlus className="h-3 w-3" /> Assign</Button>
              <Button variant="ghost" size="sm" className="h-7 text-xs gap-1"><Tag className="h-3 w-3" /> Tag</Button>
              <Button variant="ghost" size="sm" className="h-7 text-xs gap-1"><Clock className="h-3 w-3" /> Snooze</Button>
              <Button variant="ghost" size="sm" className="h-7 text-xs">Close</Button>
              <Button variant="ghost" size="icon" className="h-7 w-7"><MoreHorizontal className="h-3.5 w-3.5" /></Button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            {CONVERSATION_THREAD.map((m) => {
              if (m.role === "system") {
                return <div key={m.id} className="text-center text-[11px] text-muted-foreground py-2">— {m.body} —</div>;
              }
              if (m.role === "note") {
                return (
                  <div key={m.id} className="bg-warning/10 border border-warning/20 rounded-lg p-3 max-w-2xl">
                    <div className="flex items-center gap-2 text-[11px] text-warning mb-1">Internal note · {m.author} · {m.time}</div>
                    <div className="text-sm">{m.body}</div>
                  </div>
                );
              }
              const isCustomer = m.role === "customer";
              return (
                <div key={m.id} className={`flex gap-3 ${isCustomer ? "" : "flex-row-reverse"}`}>
                  <div className={`h-8 w-8 shrink-0 rounded-full flex items-center justify-center text-[10px] font-semibold ${
                    m.role === "ai" ? "bg-primary/20 text-primary" : "bg-gradient-to-br from-chart-4 to-primary text-primary-foreground"
                  }`}>{m.initials}</div>
                  <div className={`max-w-2xl ${isCustomer ? "" : "text-right"}`}>
                    <div className="text-[11px] text-muted-foreground mb-1 flex items-center gap-1.5 justify-start" style={isCustomer ? {} : { justifyContent: "flex-end" }}>
                      {m.role === "ai" && <Sparkles className="h-3 w-3 text-primary" />}
                      <span>{m.author}</span>
                      <span>· {m.time}</span>
                      {m.role === "ai" && m.confidence && <span className="px-1.5 py-0.5 rounded bg-primary/15 text-primary text-[10px]">conf {(m.confidence * 100).toFixed(0)}%</span>}
                    </div>
                    <div className={`inline-block text-left px-4 py-2.5 rounded-2xl text-sm ${
                      m.role === "ai" ? "bg-primary/10 border border-primary/20" : isCustomer ? "bg-muted" : "bg-accent"
                    }`}>{m.body}</div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Composer */}
          <div className="border-t border-border p-3">
            <div className="border border-border rounded-xl bg-surface">
              <div className="flex items-center gap-1 px-2 py-1.5 border-b border-border text-[11px]">
                <button className="px-2 py-1 rounded bg-accent">Reply</button>
                <button className="px-2 py-1 rounded text-muted-foreground hover:bg-accent/60">Internal note</button>
                <div className="ml-auto flex items-center gap-1">
                  <Button variant="ghost" size="sm" className="h-6 gap-1 text-[11px] text-primary"><Sparkles className="h-3 w-3" /> AI assist</Button>
                </div>
              </div>
              <textarea placeholder="Write a reply…" className="w-full px-3 py-2.5 bg-transparent text-sm resize-none focus:outline-none min-h-[80px]" />
              <div className="flex items-center gap-1 px-2 py-1.5 border-t border-border">
                <Button variant="ghost" size="icon" className="h-7 w-7"><Paperclip className="h-3.5 w-3.5" /></Button>
                <Button variant="ghost" size="icon" className="h-7 w-7"><Smile className="h-3.5 w-3.5" /></Button>
                <Button size="sm" className="ml-auto h-7 gap-1.5"><Send className="h-3 w-3" /> Send</Button>
              </div>
            </div>
          </div>
        </div>

        {/* Right context */}
        <aside className="border-l border-border overflow-y-auto p-4 space-y-4">
          <div className="text-center pb-4 border-b border-border">
            <div className="h-14 w-14 rounded-full bg-gradient-to-br from-chart-4 to-primary text-sm mx-auto flex items-center justify-center text-primary-foreground font-semibold">{active.initials}</div>
            <div className="mt-3 text-sm font-semibold">{active.customer}</div>
            <div className="text-xs text-muted-foreground">Atlas Payments · VIP</div>
          </div>
          <div className="space-y-2 text-sm">
            <div className="text-[10px] uppercase tracking-widest text-muted-foreground">Contact</div>
            <div className="flex justify-between text-xs"><span className="text-muted-foreground">Email</span><span>elena@atlaspay.com</span></div>
            <div className="flex justify-between text-xs"><span className="text-muted-foreground">Location</span><span>San Francisco, US</span></div>
            <div className="flex justify-between text-xs"><span className="text-muted-foreground">Local time</span><span>10:34 AM</span></div>
            <div className="flex justify-between text-xs"><span className="text-muted-foreground">Customer since</span><span>Mar 2024</span></div>
          </div>
          <div className="space-y-2">
            <div className="text-[10px] uppercase tracking-widest text-muted-foreground">Attributes</div>
            <div className="flex justify-between text-xs"><span className="text-muted-foreground">Plan</span><span>Enterprise</span></div>
            <div className="flex justify-between text-xs"><span className="text-muted-foreground">MRR</span><span>$4,200</span></div>
            <div className="flex justify-between text-xs"><span className="text-muted-foreground">Region</span><span>NA</span></div>
          </div>
          <div className="space-y-2">
            <div className="text-[10px] uppercase tracking-widest text-muted-foreground">Tags</div>
            <div className="flex flex-wrap gap-1">{["enterprise", "priority", "api"].map((t) => <span key={t} className="text-[10px] px-2 py-0.5 rounded-full bg-accent">{t}</span>)}</div>
          </div>
          <div className="space-y-2">
            <div className="text-[10px] uppercase tracking-widest text-muted-foreground">Open tickets</div>
            <div className="text-xs p-2 rounded border border-border">T-4821 · Webhook refund events…</div>
          </div>
        </aside>
      </div>
    </AppShell>
  );
}
