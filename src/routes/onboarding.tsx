import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Check, ArrowRight, Sparkles } from "lucide-react";

export const Route = createFileRoute("/onboarding")({
  head: () => ({ meta: [{ title: "Set up your workspace — OpsPilot" }] }),
  component: Onboarding,
});

const STEPS = ["Welcome", "Workspace", "Use case", "AI agent", "Knowledge", "Invite team", "Launch"];

function Onboarding() {
  const [step, setStep] = useState(0);
  const [uses, setUses] = useState<string[]>(["Customer Support", "AI Customer Service"]);

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <header className="h-14 border-b border-border flex items-center px-6"><Logo /></header>
      <div className="flex-1 flex">
        <aside className="w-64 border-r border-border p-6 hidden md:block">
          <div className="text-xs uppercase tracking-widest text-muted-foreground mb-4">Setup</div>
          <ol className="space-y-1">
            {STEPS.map((s, i) => (
              <li key={s} className={`flex items-center gap-3 px-2 py-2 rounded-md text-sm ${i === step ? "bg-accent text-foreground" : i < step ? "text-muted-foreground" : "text-muted-foreground/60"}`}>
                <div className={`h-5 w-5 rounded-full flex items-center justify-center text-[10px] font-semibold ${i < step ? "bg-success text-primary-foreground" : i === step ? "bg-primary text-primary-foreground" : "bg-muted border border-border"}`}>
                  {i < step ? <Check className="h-3 w-3" /> : i + 1}
                </div>
                {s}
              </li>
            ))}
          </ol>
        </aside>
        <main className="flex-1 flex items-center justify-center p-8">
          <div className="w-full max-w-lg">
            {step === 0 && (
              <div>
                <div className="h-12 w-12 rounded-xl bg-primary/15 flex items-center justify-center mb-6"><Sparkles className="h-6 w-6 text-primary" /></div>
                <h1 className="font-display text-3xl font-semibold tracking-tight">Welcome to OpsPilot</h1>
                <p className="text-muted-foreground mt-2">Let's set up your workspace in about 2 minutes.</p>
                <div className="space-y-3 mt-6"><Label>What should we call you?</Label><Input defaultValue="Khaled Rahman" /></div>
              </div>
            )}
            {step === 1 && (
              <div>
                <h1 className="font-display text-3xl font-semibold tracking-tight">Create your workspace</h1>
                <div className="grid grid-cols-2 gap-3 mt-6">
                  <div className="col-span-2 space-y-2"><Label>Company name</Label><Input defaultValue="Northstar Commerce" /></div>
                  <div className="col-span-2 space-y-2"><Label>Website</Label><Input defaultValue="northstar.co" /></div>
                  <div className="space-y-2"><Label>Industry</Label><Input defaultValue="Retail / DTC" /></div>
                  <div className="space-y-2"><Label>Company size</Label><Input defaultValue="50-100" /></div>
                  <div className="space-y-2"><Label>Country</Label><Input defaultValue="United States" /></div>
                  <div className="space-y-2"><Label>Timezone</Label><Input defaultValue="America/Los_Angeles" /></div>
                </div>
              </div>
            )}
            {step === 2 && (
              <div>
                <h1 className="font-display text-3xl font-semibold tracking-tight">What will you use OpsPilot for?</h1>
                <p className="text-muted-foreground mt-2">Pick everything that applies. You can change this later.</p>
                <div className="grid grid-cols-2 gap-2 mt-6">
                  {["Customer Support", "AI Customer Service", "Live Chat", "Email Support", "Knowledge Base", "Automation", "Customer CRM", "Analytics"].map((u) => {
                    const active = uses.includes(u);
                    return (
                      <button key={u} onClick={() => setUses((s) => active ? s.filter((x) => x !== u) : [...s, u])}
                        className={`text-left p-3 rounded-lg border text-sm transition-colors ${active ? "border-primary bg-primary/10" : "border-border hover:bg-accent/40"}`}>
                        <div className="flex items-center justify-between">{u}{active && <Check className="h-4 w-4 text-primary" />}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {step === 3 && (
              <div>
                <h1 className="font-display text-3xl font-semibold tracking-tight">Create your first AI agent</h1>
                <div className="space-y-3 mt-6">
                  <div className="space-y-2"><Label>Agent name</Label><Input defaultValue="Alex" /></div>
                  <div className="space-y-2"><Label>Role</Label><Input defaultValue="Customer Support AI" /></div>
                  <div className="space-y-2"><Label>Tone</Label><Input defaultValue="Friendly, concise" /></div>
                  <div className="space-y-2"><Label>Primary language</Label><Input defaultValue="English" /></div>
                </div>
              </div>
            )}
            {step === 4 && (
              <div>
                <h1 className="font-display text-3xl font-semibold tracking-tight">Add your knowledge</h1>
                <p className="text-muted-foreground mt-2">Point Alex at your existing content so it can start answering.</p>
                <div className="space-y-3 mt-6">
                  <div className="space-y-2"><Label>Website URL to crawl</Label><Input defaultValue="https://northstar.co/help" /></div>
                  <div className="text-sm text-muted-foreground text-center py-2">— or —</div>
                  <Button variant="outline" className="w-full">Upload documents</Button>
                  <button className="text-xs text-muted-foreground hover:text-foreground text-center w-full">Skip for now</button>
                </div>
              </div>
            )}
            {step === 5 && (
              <div>
                <h1 className="font-display text-3xl font-semibold tracking-tight">Invite your team</h1>
                <div className="space-y-3 mt-6">
                  <div className="flex gap-2"><Input placeholder="teammate@company.com" /><Button variant="outline">Agent</Button></div>
                  <div className="flex gap-2"><Input placeholder="teammate@company.com" /><Button variant="outline">Agent</Button></div>
                  <button className="text-xs text-muted-foreground hover:text-foreground">+ Add another</button>
                </div>
              </div>
            )}
            {step === 6 && (
              <div className="text-center">
                <div className="h-16 w-16 rounded-2xl bg-gradient-to-br from-primary to-chart-4 mx-auto flex items-center justify-center mb-6 shadow-lg shadow-primary/30">
                  <Check className="h-8 w-8 text-primary-foreground" />
                </div>
                <h1 className="font-display text-3xl font-semibold tracking-tight">Your workspace is ready</h1>
                <p className="text-muted-foreground mt-2">Alex is trained and ready to go. Let's open the operations center.</p>
                <Link to="/app"><Button size="lg" className="mt-8 gap-2">Launch OpsPilot <ArrowRight className="h-4 w-4" /></Button></Link>
              </div>
            )}

            {step < 6 && (
              <div className="flex items-center justify-between mt-10">
                <Button variant="ghost" disabled={step === 0} onClick={() => setStep((s) => s - 1)}>Back</Button>
                <div className="text-xs text-muted-foreground">Step {step + 1} of {STEPS.length}</div>
                <Button onClick={() => setStep((s) => s + 1)} className="gap-2">Continue <ArrowRight className="h-4 w-4" /></Button>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
