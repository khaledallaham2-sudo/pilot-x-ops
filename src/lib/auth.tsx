import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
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

/**
 * Explicit tri-state:
 *   - "hydrating"       — first paint; getSession()/INITIAL_SESSION not yet resolved.
 *   - "authenticated"   — session + user known-good.
 *   - "unauthenticated" — no session; safe to redirect to /login.
 *
 * Route guards MUST NOT treat "hydrating" as "unauthenticated". A transient
 * network failure during hydration must fail closed to "unauthenticated"
 * (never remain "hydrating" forever) but only after getSession() has
 * definitively settled.
 */
export type AuthStatus = "hydrating" | "authenticated" | "unauthenticated";

type AuthCtx = {
  status: AuthStatus;
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  /** Set when the profiles query failed; cleared on the next successful load. */
  profileError: string | null;
  /** @deprecated prefer `status === "hydrating"`. Kept for existing callers. */
  loading: boolean;
  signOut: () => Promise<void>;
  refetchProfile: () => Promise<void>;
};

const AuthContext = createContext<AuthCtx | undefined>(undefined);
const CURRENT_ORG_KEY = "opspilot.currentOrgId";

// onAuthStateChange fires for many non-identity events (TOKEN_REFRESHED
// hourly and on tab focus, PASSWORD_RECOVERY, MFA_CHALLENGE_VERIFIED, etc.).
// We only reload the profile / mutate app state on true identity changes.
// A successful TOKEN_REFRESHED keeps the same user/session; supabase-js
// updates its own session store — we don't need to refetch the profile.
const IDENTITY_EVENTS = new Set(["SIGNED_IN", "SIGNED_OUT", "USER_UPDATED", "INITIAL_SESSION"]);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("hydrating");
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const qc = useQueryClient();
  // Tracks the user the provider currently considers signed in. Updated
  // synchronously in the auth handlers so an in-flight loadProfile can
  // detect that its response is stale (sign-out / user switch mid-fetch).
  const currentUserId = useRef<string | null>(null);

  async function loadProfile(uid: string) {
    const { data, error } = await supabase.from("profiles").select("id, email, full_name, avatar_url, onboarded_at").eq("id", uid).maybeSingle();
    // A sign-out (or identity switch) during the fetch must not let this
    // late response resurrect the previous user's profile.
    if (currentUserId.current !== uid) return;
    if (error) {
      console.warn("[auth] profile fetch failed", error);
      setProfile(null);
      setProfileError(error.message);
      return;
    }
    setProfileError(null);
    setProfile((data as Profile | null) ?? null);
  }

  useEffect(() => {
    let hydrated = false;
    let lastUserId: string | null | undefined;

    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      // Ignore events that don't change identity — TOKEN_REFRESHED in
      // particular fires ~hourly and on tab focus; reloading the profile
      // then is unnecessary and thrashes downstream queries.
      if (!IDENTITY_EVENTS.has(event)) {
        // Still keep the session object fresh so bearer-token attachers
        // that read from context stay current, but do not touch user/profile.
        setSession(s);
        return;
      }

      setSession(s);
      const nextUser = s?.user ?? null;
      setUser(nextUser);
      currentUserId.current = nextUser?.id ?? null;

      if (event === "SIGNED_OUT") {
        setProfile(null);
        setProfileError(null);
        setStatus("unauthenticated");
        try { localStorage.removeItem(CURRENT_ORG_KEY); } catch { /* noop */ }
        qc.clear();
        lastUserId = null;
        hydrated = true;
        return;
      }

      if (nextUser) {
        setStatus("authenticated");
        // Only reload the profile when the user identity actually changed.
        // Same-user INITIAL_SESSION on tab re-focus should not refetch.
        if (nextUser.id !== lastUserId) {
          lastUserId = nextUser.id;
          setTimeout(() => { void loadProfile(nextUser.id); }, 0);
        }
      } else {
        setStatus("unauthenticated");
        lastUserId = null;
      }
      hydrated = true;
    });

    // Bounded hydration: fail closed to "unauthenticated" if getSession()
    // rejects or hangs. A network blip during boot must never leave the
    // app stuck in "hydrating" forever (previously the spinner could stick
    // because setLoading(false) only ran inside .finally() on the happy path).
    supabase.auth.getSession()
      .then(({ data }) => {
        if (hydrated) return; // onAuthStateChange already resolved it
        setSession(data.session);
        setUser(data.session?.user ?? null);
        currentUserId.current = data.session?.user?.id ?? null;
        if (data.session?.user) {
          lastUserId = data.session.user.id;
          setStatus("authenticated");
          void loadProfile(data.session.user.id);
        } else {
          setStatus("unauthenticated");
        }
        hydrated = true;
      })
      .catch((err) => {
        console.warn("[auth] getSession() failed during hydration; treating as unauthenticated", err);
        if (hydrated) return;
        setStatus("unauthenticated");
        hydrated = true;
      });

    return () => { sub.subscription.unsubscribe(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const value: AuthCtx = {
    status,
    session,
    user,
    profile,
    profileError,
    loading: status === "hydrating",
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
