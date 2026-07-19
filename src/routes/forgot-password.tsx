import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

export const Route = createFileRoute("/forgot-password")({
  head: () => ({ meta: [{ title: "Reset password — OpsPilot" }] }),
  component: Forgot,
});

function Forgot() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const redirectTo = typeof window !== "undefined" ? `${window.location.origin}/reset-password` : undefined;
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    setSent(true);
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-8">
      <form onSubmit={onSubmit} className="w-full max-w-sm">
        <Link to="/"><Logo /></Link>
        <h1 className="font-display text-2xl font-semibold tracking-tight mt-10">Reset your password</h1>
        <p className="text-sm text-muted-foreground mt-1">We'll email you a secure link to set a new one.</p>
        {sent ? (
          <div className="mt-8 rounded-md border border-border bg-surface p-4 text-sm">
            If an account exists for <strong>{email}</strong>, a reset link is on its way.
          </div>
        ) : (
          <div className="mt-8 space-y-4">
            <div className="space-y-2"><Label>Work email</Label><Input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
            <Button type="submit" disabled={busy} className="w-full h-10">{busy ? "Sending…" : "Send reset link"}</Button>
          </div>
        )}
        <p className="mt-6 text-xs text-center text-muted-foreground">
          <Link to="/login" className="text-foreground hover:underline">Back to sign in</Link>
        </p>
      </form>
    </div>
  );
}
