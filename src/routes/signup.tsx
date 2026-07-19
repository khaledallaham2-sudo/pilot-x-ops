import { createFileRoute, Link } from "@tanstack/react-router";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Check } from "lucide-react";

export const Route = createFileRoute("/signup")({
  head: () => ({ meta: [{ title: "Create account — OpsPilot" }] }),
  component: Signup,
});

function Signup() {
  return (
    <div className="min-h-screen grid md:grid-cols-2">
      <div className="flex items-center justify-center p-8">
        <div className="w-full max-w-sm">
          <Link to="/"><Logo /></Link>
          <div className="mt-10">
            <h1 className="font-display text-2xl font-semibold tracking-tight">Create your workspace</h1>
            <p className="text-sm text-muted-foreground mt-1">14-day trial. No credit card required.</p>
          </div>
          <div className="mt-8 space-y-4">
            <Button variant="outline" className="w-full h-10 gap-2">Continue with Google</Button>
            <div className="space-y-2"><Label>Full name</Label><Input placeholder="Ada Lovelace" /></div>
            <div className="space-y-2"><Label>Work email</Label><Input type="email" placeholder="you@company.com" /></div>
            <div className="space-y-2"><Label>Password</Label><Input type="password" placeholder="At least 12 characters" /></div>
            <Link to="/onboarding"><Button className="w-full h-10">Create account</Button></Link>
            <p className="text-xs text-center text-muted-foreground">Already have an account? <Link to="/login" className="text-foreground hover:underline">Sign in</Link></p>
          </div>
        </div>
      </div>
      <div className="hidden md:flex relative border-l border-border bg-surface overflow-hidden items-center justify-center p-12">
        <div className="absolute inset-0 grid-fade opacity-50" />
        <div className="relative max-w-md space-y-4">
          <div className="text-xs uppercase tracking-widest text-primary">What you get</div>
          <h2 className="font-display text-3xl font-semibold tracking-tight">The full OpsPilot platform, day one.</h2>
          <ul className="space-y-3 mt-6">
            {["Unified inbox across every channel", "Deploy your first AI agent in minutes", "Import knowledge from your website", "Automations, analytics, and SLA policies", "Team collaboration with role permissions"].map((x) => (
              <li key={x} className="flex items-center gap-2 text-sm"><Check className="h-4 w-4 text-success" />{x}</li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
