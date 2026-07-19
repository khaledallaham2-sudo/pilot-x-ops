import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type Profile = {
  id: string;
  email: string | null;
  full_name: string | null;
  avatar_url: string | null;
  onboarded_at: string | null;
};

export type OrgMembership = {
  organization_id: string;
  role: "owner" | "admin" | "manager" | "agent" | "viewer";
  organizations: {
    id: string;
    name: string;
    plan: string | null;
    slug: string | null;
  };
};

type AuthCtx = {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  signOut: () => Promise<void>;
  refetchProfile: () => Promise<void>;
};

const AuthContext = createContext<AuthCtx | undefined>(undefined);
const CURRENT_ORG_KEY = "opspilot.currentOrgId";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const qc = useQueryClient();

  async function loadProfile(uid: string) {
    const { data } = await supabase.from("profiles").select("id, email, full_name, avatar_url, onboarded_at").eq("id", uid).maybeSingle();
    setProfile((data as Profile | null) ?? null);
  }

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      setUser(s?.user ?? null);
      if (event === "SIGNED_OUT") {
        setProfile(null);
        try { localStorage.removeItem(CURRENT_ORG_KEY); } catch { /* noop */ }
        qc.clear();
      } else if (s?.user) {
        // defer to avoid deadlocks
        setTimeout(() => { void loadProfile(s.user.id); }, 0);
      }
    });

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setUser(data.session?.user ?? null);
      if (data.session?.user) void loadProfile(data.session.user.id).finally(() => setLoading(false));
      else setLoading(false);
    });

    return () => { sub.subscription.unsubscribe(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const value: AuthCtx = {
    session,
    user,
    profile,
    loading,
    signOut: async () => { await supabase.auth.signOut(); },
    refetchProfile: async () => { if (user) await loadProfile(user.id); },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const c = useContext(AuthContext);
  if (!c) throw new Error("useAuth must be used inside AuthProvider");
  return c;
}

export function useOrgs() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["orgs", user?.id],
    enabled: !!user,
    queryFn: async (): Promise<OrgMembership[]> => {
      const { data, error } = await supabase
        .from("organization_members")
        .select("organization_id, role, organizations!inner(id, name, plan, slug)")
        .eq("user_id", user!.id)
        .eq("status", "active")
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as unknown as OrgMembership[];
    },
  });
}

export function useCurrentOrgId(): [string | null, (id: string) => void] {
  const [id, setId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    try { return localStorage.getItem(CURRENT_ORG_KEY); } catch { return null; }
  });
  const { data: orgs } = useOrgs();

  useEffect(() => {
    if (!orgs || orgs.length === 0) return;
    if (!id || !orgs.find((o) => o.organization_id === id)) {
      const first = orgs[0].organization_id;
      setId(first);
      try { localStorage.setItem(CURRENT_ORG_KEY, first); } catch { /* noop */ }
    }
  }, [orgs, id]);

  const set = (next: string) => {
    setId(next);
    try { localStorage.setItem(CURRENT_ORG_KEY, next); } catch { /* noop */ }
  };
  return [id, set];
}

export function useCurrentOrg() {
  const [id, setId] = useCurrentOrgId();
  const { data: orgs, isLoading } = useOrgs();
  const membership = orgs?.find((o) => o.organization_id === id) ?? null;
  return { orgId: id, setOrgId: setId, orgs: orgs ?? [], membership, loading: isLoading };
}
