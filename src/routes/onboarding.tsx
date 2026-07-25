import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Check, ArrowRight, Sparkles, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth, useOrgs } from "@/lib/auth";
import { toast } from "sonner";

export const Route = createFileRoute("/onboarding")({
  head: () => ({ meta: [{ title: "Set up your workspace — OpsPilot" }] }),
  component: Onboarding,
});

const STEPS = ["Welcome", "Workspace", "Use case", "AI agent", "Launch"];

function Onboarding() {
  const nav = useNavigate();
  const { user, profile, loading, refetchProfile } = useAuth();
  const { data: orgs, isLoading: orgsLoading } = useOrgs();
  const [step, setStep] = useState(0);
  const [uses, setUses] = useState<string[]>(["Customer Support", "AI Customer Service"]);
  const [name, setName] = useState("");
  const [orgName, setOrgName] = useState("");
  const [website, setWebsite] = useState("");
  const [industry, setIndustry] = useState("");
  const [size, setSize] = useState("");
  const [country, setCountry] = useState("United States");
  const [tz, setTz] = useState("UTC");
  const [agentName, setAgentName] = useState("Alex");
  const [agentTone, setAgentTone] = useState("Friendly, concise");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (loading) return;
    if (!user) { nav({ to: "/login", replace: true }); return; }
    if (profile?.onboarded_at) {
      // Only send an onboarded user to /app when they actually have an
      // active org. With zero active orgs (org deleted, membership
      // deactivated, or a previous launch that failed after onboarded_at
      // was set) AppGate bounces /app → /onboarding — redirecting back
      // here would loop forever, so land on the workspace step instead.
      if (orgsLoading) return;
      if (orgs && orgs.length > 0) { nav({ to: "/app", replace: true }); return; }
      setStep(1);
      return;
    }
    if (profile?.full_name && !name) setName(profile.full_name);
    if (!tz || tz === "UTC") try { setTz(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"); } catch { /* noop */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, profile, loading, orgs, orgsLoading]);

  async function finish() {
    if (!user) return;
    if (!orgName.trim()) { setStep(1); toast.error("Workspace name is required"); return; }
    setSaving(true);
    try {
      if (name && name !== profile?.full_name) {
        const { error } = await supabase.from("profiles").update({ full_name: name }).eq("id", user.id);
        if (error) throw error;
      }

      // Reuse an org the user already owns instead of blindly inserting a
      // new one — a retry after a partial failure (e.g. the onboarded_at
      // update failed on the first attempt) must not create a duplicate.
      const { data: owned, error: ownedErr } = await supabase
        .from("organization_members")
        .select("organization_id")
        .eq("user_id", user.id)
        .eq("role", "owner")
        .eq("status", "active")
        .order("created_at", { ascending: true })
        .limit(1);
      if (ownedErr) throw ownedErr;

      let orgId: string;
      let createdNew = false;
      if (owned && owned.length > 0) {
        orgId = owned[0].organization_id;
      } else {
        const { data: newOrgId, error: orgErr } = await supabase.rpc("create_organization", {
          _name: orgName.trim(),
          _website: website || undefined,
          _industry: industry || undefined,
          _size: size || undefined,
          _country: country || undefined,
          _timezone: tz || "UTC",
          _onboarding: { uses },
        });
        if (orgErr || !newOrgId) throw orgErr ?? new Error("Failed to create organization");
        orgId = newOrgId;
        createdNew = true;
      }

      // Seed the default agent/team only for a freshly created org — on the
      // reuse path they were already inserted by the first attempt.
      if (createdNew) {
        if (agentName.trim()) {
          const { error } = await supabase.from("ai_agents").insert({
            organization_id: orgId,
            name: agentName.trim(),
            role: "Customer Support AI",
            tone: agentTone,
            status: "active",
          });
          if (error) throw error;
        }

        // seed a default team so team assignment works
        const { error } = await supabase.from("teams").insert({ organization_id: orgId, name: "Support" });
        if (error) throw error;
      }

      const { error: onboardErr } = await supabase.from("profiles").update({ onboarded_at: new Date().toISOString() }).eq("id", user.id);
      if (onboardErr) throw onboardErr;
      await refetchProfile();

      try { localStorage.setItem("opspilot.currentOrgId", orgId); } catch { /* noop */ }
      toast.success("Workspace ready");
      nav({ to: "/app", replace: true });
    } catch (e: unknown) {
      // Log full detail server-side via console (captured by Lovable) but
      // show the user a concise, actionable message + stable error code.
      console.error("[onboarding] failed", e);
      const raw = e instanceof Error ? e.message : String(e ?? "");
      let msg = "We couldn't finish setting up your workspace. Please try again.";
      if (/plan_limit_reached/i.test(raw)) msg = "Your plan's limit was reached. Contact support.";
      else if (/Not authorized/i.test(raw)) msg = "Session expired — please sign in again.";
      else if (/duplicate key|unique/i.test(raw)) msg = "A workspace with that name already exists.";
      toast.error(msg, { description: `Error code: ONBOARDING_FAILED` });
    } finally {
      setSaving(false);
    }
  }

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
                <p className="text-muted-foreground mt-2">Let's set up your workspace.</p>
                <div className="space-y-3 mt-6"><Label>What should we call you?</Label><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ada Lovelace" /></div>
              </div>
            )}
            {step === 1 && (
              <div>
                <h1 className="font-display text-3xl font-semibold tracking-tight">Create your workspace</h1>
                <div className="grid grid-cols-2 gap-3 mt-6">
                  <div className="col-span-2 space-y-2"><Label>Company name</Label><Input value={orgName} onChange={(e) => setOrgName(e.target.value)} placeholder="Acme Inc." required /></div>
                  <div className="col-span-2 space-y-2"><Label>Website</Label><Input value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="company.com" /></div>
                  <div className="space-y-2"><Label>Industry</Label><Input value={industry} onChange={(e) => setIndustry(e.target.value)} /></div>
                  <div className="space-y-2"><Label>Company size</Label><Input value={size} onChange={(e) => setSize(e.target.value)} /></div>
                  <div className="space-y-2"><Label>Country</Label><Input value={country} onChange={(e) => setCountry(e.target.value)} /></div>
                  <div className="space-y-2"><Label>Timezone</Label><Input value={tz} onChange={(e) => setTz(e.target.value)} /></div>
                </div>
              </div>
            )}
            {step === 2 && (
              <div>
                <h1 className="font-display text-3xl font-semibold tracking-tight">What will you use OpsPilot for?</h1>
                <p className="text-muted-foreground mt-2">Pick everything that applies.</p>
                <div className="grid grid-cols-2 gap-2 mt-6">
                  {["Customer Support","AI Customer Service","Live Chat","Email Support","Knowledge Base","Automation","Customer CRM","Analytics"].map((u) => {
                    const active = uses.includes(u);
                    return (
                      <button type="button" key={u} onClick={() => setUses((s) => active ? s.filter((x) => x !== u) : [...s, u])}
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
                <p className="text-muted-foreground mt-2">You can edit these later in AI Agents.</p>
                <div className="space-y-3 mt-6">
                  <div className="space-y-2"><Label>Agent name</Label><Input value={agentName} onChange={(e) => setAgentName(e.target.value)} /></div>
                  <div className="space-y-2"><Label>Tone</Label><Input value={agentTone} onChange={(e) => setAgentTone(e.target.value)} /></div>
                </div>
              </div>
            )}
            {step === 4 && (
              <div className="text-center">
                <div className="h-16 w-16 rounded-2xl bg-gradient-to-br from-primary to-chart-4 mx-auto flex items-center justify-center mb-6 shadow-lg shadow-primary/30">
                  <Check className="h-8 w-8 text-primary-foreground" />
                </div>
                <h1 className="font-display text-3xl font-semibold tracking-tight">You're all set</h1>
                <p className="text-muted-foreground mt-2">Launch your operations center.</p>
                <Button size="lg" onClick={finish} disabled={saving} className="mt-8 gap-2">
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
                  {saving ? "Setting up…" : "Launch OpsPilot"}
                </Button>
              </div>
            )}

            {step < 4 && (
              <div className="flex items-center justify-between mt-10">
                <Button type="button" variant="ghost" disabled={step === 0} onClick={() => setStep((s) => s - 1)}>Back</Button>
                <div className="text-xs text-muted-foreground">Step {step + 1} of {STEPS.length}</div>
                <Button type="button" onClick={() => setStep((s) => s + 1)} className="gap-2">Continue <ArrowRight className="h-4 w-4" /></Button>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
