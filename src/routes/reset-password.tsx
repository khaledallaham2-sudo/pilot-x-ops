import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

export const Route = createFileRoute("/reset-password")({
  head: () => ({ meta: [{ title: "Set new password — OpsPilot" }] }),
  component: Reset,
});

function Reset() {
  const nav = useNavigate();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 8) { toast.error("Password must be at least 8 characters"); return; }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Password updated");
    nav({ to: "/app", replace: true });
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-8">
      <form onSubmit={onSubmit} className="w-full max-w-sm">
        <Link to="/"><Logo /></Link>
        <h1 className="font-display text-2xl font-semibold tracking-tight mt-10">Set a new password</h1>
        <p className="text-sm text-muted-foreground mt-1">Choose something you haven't used before.</p>
        <div className="mt-8 space-y-4">
          <div className="space-y-2"><Label>New password</Label><Input required type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
          <Button type="submit" disabled={busy} className="w-full h-10">{busy ? "Updating…" : "Update password"}</Button>
        </div>
      </form>
    </div>
  );
}
