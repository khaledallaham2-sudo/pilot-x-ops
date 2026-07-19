import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { toast } from "sonner";
import { humanError } from "@/lib/format";

export const Route = createFileRoute("/login")({
  head: () => ({ meta: [{ title: "Sign in — OpsPilot" }] }),
  component: Login,
});

function Login() {
  const nav = useNavigate();
  const { user, profile, loading } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (loading || !user) return;
    if (profile && !profile.onboarded_at) nav({ to: "/onboarding", replace: true });
    else if (profile) nav({ to: "/app", replace: true });
  }, [user, profile, loading, nav]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Welcome back");
  }

  return (
    <div className="min-h-screen grid md:grid-cols-2">
      <div className="flex items-center justify-center p-8">
        <form onSubmit={onSubmit} className="w-full max-w-sm">
          <Link to="/"><Logo /></Link>
          <div className="mt-10">
            <h1 className="font-display text-2xl font-semibold tracking-tight">Welcome back</h1>
            <p className="text-sm text-muted-foreground mt-1">Sign in to your workspace to continue.</p>
          </div>
          <div className="mt-8 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="e">Work email</Label>
              <Input id="e" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
            </div>
            <div className="space-y-2">
              <div className="flex justify-between items-center">
                <Label htmlFor="p">Password</Label>
                <Link to="/forgot-password" className="text-xs text-muted-foreground hover:text-foreground">Forgot?</Link>
              </div>
              <Input id="p" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
            </div>
            <Button type="submit" disabled={busy} className="w-full h-10">{busy ? "Signing in…" : "Sign in"}</Button>
            <p className="text-xs text-center text-muted-foreground">Don't have an account? <Link to="/signup" className="text-foreground hover:underline">Create one</Link></p>
          </div>
        </form>
      </div>
      <div className="hidden md:block relative border-l border-border bg-surface overflow-hidden">
        <div className="absolute inset-0 grid-fade opacity-50" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-96 w-96 rounded-full bg-primary/20 blur-3xl" />
        <div className="relative h-full flex items-center justify-center p-12">
          <blockquote className="max-w-md">
            <p className="font-display text-2xl font-medium leading-snug">"OpsPilot cut our first response time by 62% in the first month."</p>
            <footer className="mt-6 text-sm text-muted-foreground">— Sarah Whitmore, VP Support at Northstar Commerce</footer>
          </blockquote>
        </div>
      </div>
    </div>
  );
}

// silence unused
void humanError;
