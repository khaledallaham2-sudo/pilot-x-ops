import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Sparkles, Inbox, Zap, BarChart3, BookOpen, Shield, Check, Bot, Users } from "lucide-react";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/")({ component: Landing });

function Landing() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Nav */}
      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur-xl">
        <div className="mx-auto max-w-7xl h-16 px-6 flex items-center gap-8">
          <Logo />
          <nav className="hidden md:flex items-center gap-6 text-sm text-muted-foreground">
            <a href="#product" className="hover:text-foreground transition-colors">Product</a>
            <a href="#agents" className="hover:text-foreground transition-colors">AI Agents</a>
            <a href="#product" className="hover:text-foreground transition-colors">Inbox</a>
            <a href="#product" className="hover:text-foreground transition-colors">Automation</a>
            <a href="#pricing" className="hover:text-foreground transition-colors">Pricing</a>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <Link to="/login"><Button variant="ghost" size="sm">Sign in</Button></Link>
            <Link to="/signup"><Button size="sm" className="gap-1.5">Start free <ArrowRight className="h-3.5 w-3.5" /></Button></Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 grid-fade opacity-60" />
        <div className="absolute top-40 left-1/2 -translate-x-1/2 h-[420px] w-[720px] rounded-full bg-primary/20 blur-[140px]" />
        <div className="relative mx-auto max-w-6xl px-6 pt-28 pb-24 text-center">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-border bg-surface/60 text-xs text-muted-foreground mb-8">
            <span className="h-1.5 w-1.5 rounded-full bg-success" />
            Now with AI Copilot and multi-agent orchestration
          </div>
          <h1 className="font-display text-5xl md:text-7xl font-semibold tracking-tight leading-[1.02] max-w-4xl mx-auto">
            Run customer operations with AI and humans working as one team.
          </h1>
          <p className="mt-6 text-lg md:text-xl text-muted-foreground max-w-2xl mx-auto leading-relaxed">
            OpsPilot unifies conversations, customers, tickets, AI agents, knowledge and automation in one intelligent operating system.
          </p>
          <div className="mt-10 flex items-center justify-center gap-3">
            <Link to="/signup"><Button size="lg" className="h-11 px-5 gap-2">Start free <ArrowRight className="h-4 w-4" /></Button></Link>
            <Link to="/signup"><Button size="lg" variant="outline" className="h-11 px-5">See a live demo</Button></Link>
          </div>
          <p className="mt-4 text-xs text-muted-foreground">Free 14-day trial · No credit card required</p>
        </div>

        {/* Product visual */}
        <div className="relative mx-auto max-w-6xl px-6 pb-20">
          <div className="rounded-xl border border-border bg-surface shadow-2xl shadow-primary/10 overflow-hidden">
            <div className="h-9 border-b border-border bg-surface-elevated flex items-center gap-1.5 px-3">
              <div className="h-2.5 w-2.5 rounded-full bg-destructive/60" />
              <div className="h-2.5 w-2.5 rounded-full bg-warning/60" />
              <div className="h-2.5 w-2.5 rounded-full bg-success/60" />
              <div className="mx-auto text-[11px] text-muted-foreground font-mono">app.opspilot.com/inbox</div>
            </div>
            <div className="grid grid-cols-12 h-[440px]">
              <div className="col-span-2 border-r border-border bg-sidebar p-3 space-y-1">
                {["All", "Unassigned", "Assigned to me", "AI handling", "Waiting", "Closed"].map((l, i) => (
                  <div key={l} className={`text-[11px] px-2 py-1.5 rounded ${i === 3 ? "bg-primary/15 text-primary" : "text-muted-foreground"}`}>{l}</div>
                ))}
              </div>
              <div className="col-span-4 border-r border-border overflow-hidden">
                {[
                  { n: "Elena Vasquez", p: "Webhook payload missing transaction_id…", t: "12m", u: true },
                  { n: "Amara Okafor", p: "Loving the new dashboard. Quick q…", t: "18m", u: true },
                  { n: "Rosa Delgado", p: "My return shipment shows delivered…", t: "42m", u: false },
                  { n: "Henrik Solberg", p: "Order #48291 arrived damaged.", t: "1h", u: true },
                  { n: "Tomas Berg", p: "Can we schedule a call about pricing?", t: "1h", u: false },
                ].map((c) => (
                  <div key={c.n} className="p-3 border-b border-border hover:bg-accent/30">
                    <div className="flex items-center gap-2">
                      <div className="h-6 w-6 rounded-full bg-gradient-to-br from-chart-4 to-primary text-[9px] flex items-center justify-center text-primary-foreground font-semibold">{c.n.split(" ").map((x) => x[0]).join("")}</div>
                      <div className="text-[11px] font-medium">{c.n}</div>
                      {c.u && <div className="ml-auto h-1.5 w-1.5 rounded-full bg-primary" />}
                      <div className={`text-[10px] ${c.u ? "" : "text-muted-foreground"}`}>{c.t}</div>
                    </div>
                    <div className="text-[11px] text-muted-foreground mt-1 truncate">{c.p}</div>
                  </div>
                ))}
              </div>
              <div className="col-span-6 p-5 space-y-3">
                <div className="flex items-center gap-2 pb-3 border-b border-border">
                  <div className="h-7 w-7 rounded-full bg-gradient-to-br from-chart-4 to-primary text-[10px] flex items-center justify-center text-primary-foreground font-semibold">EV</div>
                  <div>
                    <div className="text-[12px] font-medium">Elena Vasquez</div>
                    <div className="text-[10px] text-muted-foreground">Atlas Payments · VIP</div>
                  </div>
                  <div className="ml-auto flex items-center gap-1 text-[10px] px-2 py-0.5 rounded bg-warning/15 text-warning">
                    <Bot className="h-3 w-3" /> AI escalated
                  </div>
                </div>
                <div className="text-[11px] bg-muted/40 rounded-lg p-3 border border-border">
                  Hey team — we're integrating your webhooks for refund reconciliation and the payload arriving from <span className="font-mono text-primary">refund.completed</span> events is missing <span className="font-mono">transaction_id</span>…
                </div>
                <div className="text-[11px] bg-primary/10 border border-primary/20 rounded-lg p-3">
                  <div className="flex items-center gap-1.5 mb-1 text-primary"><Sparkles className="h-3 w-3" /> AI · Alex</div>
                  I checked our webhook event schema — <span className="font-mono">transaction_id</span> is included on refund events only when the parent charge was API-created…
                </div>
                <div className="rounded-lg border border-border p-3 space-y-1.5">
                  <div className="text-[10px] text-muted-foreground uppercase tracking-wider">AI suggestion</div>
                  <div className="text-[11px]">Draft a reply asking Elena to confirm charge creation method and share an event ID.</div>
                  <div className="flex gap-1.5 pt-1">
                    <div className="text-[10px] px-2 py-1 rounded bg-primary text-primary-foreground">Use suggestion</div>
                    <div className="text-[10px] px-2 py-1 rounded border border-border">Improve</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Feature grid */}
      <section id="product" className="mx-auto max-w-6xl px-6 py-24">
        <div className="text-center max-w-2xl mx-auto mb-16">
          <div className="text-xs uppercase tracking-widest text-primary mb-3">One operating system</div>
          <h2 className="font-display text-4xl md:text-5xl font-semibold tracking-tight">Everything your support team needs. Nothing they don't.</h2>
        </div>
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            { icon: Inbox, title: "Unified inbox", desc: "Every conversation across email, chat, and portal — routed, prioritized, and SLA-aware." },
            { icon: Sparkles, title: "AI agents", desc: "Deploy specialized agents with knowledge, permissions, and escalation rules you control." },
            { icon: BookOpen, title: "Living knowledge", desc: "Crawl your site, upload docs, and watch AI resolutions climb. Knowledge gaps surface automatically." },
            { icon: Zap, title: "Automation", desc: "Visual workflows for routing, tagging, escalation, and human-in-the-loop handoffs." },
            { icon: BarChart3, title: "Analytics", desc: "First response time, resolution rate, CSAT, AI performance — all in one operations pulse." },
            { icon: Shield, title: "Enterprise-grade", desc: "Row-level tenant isolation, audit logs, SSO-ready, GDPR-conscious architecture." },
          ].map((f) => (
            <div key={f.title} className="rounded-xl border border-border bg-surface p-6 hover:border-primary/40 transition-colors">
              <div className="h-9 w-9 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center mb-4">
                <f.icon className="h-4.5 w-4.5 text-primary" />
              </div>
              <h3 className="text-base font-semibold mb-1.5">{f.title}</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* AI + Human collab */}
      <section id="agents" className="border-y border-border bg-surface/40">
        <div className="mx-auto max-w-6xl px-6 py-24 grid md:grid-cols-2 gap-16 items-center">
          <div>
            <div className="text-xs uppercase tracking-widest text-primary mb-3">AI + Human, together</div>
            <h2 className="font-display text-4xl font-semibold tracking-tight mb-5">AI handles the volume. Humans handle the moments that matter.</h2>
            <p className="text-muted-foreground leading-relaxed mb-6">Choose the mode per inbox: human-only, AI copilot, AI-first, or fully automated. Agents can take over from AI instantly — with full history preserved.</p>
            <ul className="space-y-3">
              {["AI drafts, humans approve", "Instant takeover, no context lost", "Confidence-based escalation", "Quality review loop for continuous improvement"].map((x) => (
                <li key={x} className="flex items-center gap-2.5 text-sm"><Check className="h-4 w-4 text-success" />{x}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-xl border border-border bg-background p-6 space-y-3">
            {[
              { mode: "Human only", d: "Traditional support workflow", active: false },
              { mode: "AI Copilot", d: "AI drafts, human approves", active: true },
              { mode: "AI First", d: "AI handles unless escalation triggers", active: false },
              { mode: "Fully Automated", d: "AI resolves eligible conversations", active: false },
            ].map((m) => (
              <div key={m.mode} className={`p-4 rounded-lg border ${m.active ? "border-primary bg-primary/5" : "border-border"}`}>
                <div className="flex items-center justify-between">
                  <div className="font-medium text-sm">{m.mode}</div>
                  {m.active && <div className="text-[10px] px-2 py-0.5 rounded-full bg-primary text-primary-foreground">Active</div>}
                </div>
                <div className="text-xs text-muted-foreground mt-1">{m.d}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="mx-auto max-w-6xl px-6 py-24">
        <div className="text-center max-w-2xl mx-auto mb-14">
          <div className="text-xs uppercase tracking-widest text-primary mb-3">Pricing</div>
          <h2 className="font-display text-4xl md:text-5xl font-semibold tracking-tight">Priced for teams that want to move fast.</h2>
        </div>
        <div className="grid md:grid-cols-4 gap-4">
          {[
            { name: "Starter", price: "$99", features: ["3 seats", "1 AI agent", "1,000 AI conversations", "Email + Chat"] },
            { name: "Professional", price: "$299", features: ["10 seats", "5 AI agents", "10,000 AI conversations", "All channels", "Automations"] },
            { name: "Business", price: "$799", features: ["25 seats", "Unlimited agents", "50,000 AI conversations", "SLA policies", "API + Webhooks"], featured: true },
            { name: "Enterprise", price: "Custom", features: ["Unlimited seats", "SSO / SAML", "Dedicated support", "SOC2 assistance", "Custom SLA"] },
          ].map((p) => (
            <div key={p.name} className={`rounded-xl border p-6 ${p.featured ? "border-primary bg-primary/5 relative" : "border-border bg-surface"}`}>
              {p.featured && <div className="absolute -top-2.5 left-6 text-[10px] font-medium px-2 py-0.5 rounded bg-primary text-primary-foreground">Most popular</div>}
              <div className="text-sm font-medium">{p.name}</div>
              <div className="mt-3 flex items-baseline gap-1">
                <span className="font-display text-3xl font-semibold">{p.price}</span>
                {p.price !== "Custom" && <span className="text-xs text-muted-foreground">/month</span>}
              </div>
              <ul className="mt-5 space-y-2">
                {p.features.map((f) => <li key={f} className="text-xs text-muted-foreground flex items-start gap-2"><Check className="h-3.5 w-3.5 text-success mt-0.5 shrink-0" />{f}</li>)}
              </ul>
              <Link to="/signup"><Button size="sm" variant={p.featured ? "default" : "outline"} className="w-full mt-6">Start free</Button></Link>
            </div>
          ))}
        </div>
      </section>

      {/* Final CTA */}
      <section className="relative overflow-hidden border-t border-border">
        <div className="absolute inset-0 grid-fade opacity-40" />
        <div className="relative mx-auto max-w-4xl px-6 py-24 text-center">
          <h2 className="font-display text-4xl md:text-5xl font-semibold tracking-tight">Ready to give your team an operating system?</h2>
          <p className="mt-4 text-muted-foreground">Set up in minutes. Import your knowledge. Launch your first AI agent today.</p>
          <div className="mt-8 flex items-center justify-center gap-3">
            <Link to="/signup"><Button size="lg" className="h-11 px-6 gap-2">Start free <ArrowRight className="h-4 w-4" /></Button></Link>
            <Link to="/app"><Button size="lg" variant="outline" className="h-11 px-6">See the product</Button></Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-border">
        <div className="mx-auto max-w-6xl px-6 py-8 flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
          <Logo />
          <span className="ml-auto">© 2026 OpsPilot Systems, Inc.</span>
          <span>Privacy</span>
          <span>Terms</span>
          <span>Security</span>
        </div>
      </footer>
      {/* unused suppress */}
      <div className="hidden"><Users /></div>
    </div>
  );
}
