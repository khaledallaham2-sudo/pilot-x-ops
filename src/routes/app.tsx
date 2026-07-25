import { createFileRoute, Outlet, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth, useCurrentOrg } from "@/lib/auth";

export const Route = createFileRoute("/app")({
  component: AppGate,
});

function AppGate() {
  const nav = useNavigate();
  const { user, profile, profileError, loading, refetchProfile } = useAuth();
  const { orgs, loading: orgsLoading } = useCurrentOrg();

  useEffect(() => {
    if (loading) return;
    if (!user) { nav({ to: "/login", replace: true }); return; }
    if (profile && !profile.onboarded_at) { nav({ to: "/onboarding", replace: true }); return; }
    if (!orgsLoading && orgs.length === 0 && profile) {
      // profile marked onboarded but no orgs — send back through onboarding
      nav({ to: "/onboarding", replace: true });
    }
  }, [user, profile, loading, orgs, orgsLoading, nav]);

  if (!loading && user && !profile && profileError) {
    // Profile fetch failed — don't strand the user on a spinner forever.
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-background gap-3">
        <p className="text-sm text-muted-foreground">We couldn't load your profile. Check your connection and try again.</p>
        <Button variant="outline" onClick={() => void refetchProfile()}>Retry</Button>
      </div>
    );
  }

  if (loading || !user || !profile || orgsLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 text-muted-foreground animate-spin" />
      </div>
    );
  }
  return <Outlet />;
}
