/**
 * Regression coverage for the two AuthProvider hardening changes:
 *
 *   1. onAuthStateChange must be filtered — TOKEN_REFRESHED and other
 *      non-identity events must NOT re-run loadProfile / mutate app state.
 *   2. AuthProvider must expose an explicit tri-state status
 *      ("hydrating" | "authenticated" | "unauthenticated") and MUST NOT
 *      remain in "hydrating" if getSession() rejects.
 *
 * These are pure source-inspection tests (no jsdom / no live supabase),
 * consistent with the rest of tests/security/*. They pin the contract so a
 * future refactor cannot silently re-introduce the "spinner stuck forever"
 * or "profile refetched on every tab focus" bugs.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const authSrc = readFileSync(resolve(__dirname, "../../src/lib/auth.tsx"), "utf8");

describe("AuthProvider — onAuthStateChange event filtering", () => {
  test("declares an identity-event allowlist", () => {
    // A Set/array literal listing only the identity-changing events.
    expect(authSrc).toMatch(/IDENTITY_EVENTS\s*=\s*new Set\(/);
    expect(authSrc).toMatch(/"SIGNED_IN"/);
    expect(authSrc).toMatch(/"SIGNED_OUT"/);
    expect(authSrc).toMatch(/"USER_UPDATED"/);
    expect(authSrc).toMatch(/"INITIAL_SESSION"/);
  });

  test("TOKEN_REFRESHED is NOT in the identity allowlist", () => {
    // TOKEN_REFRESHED fires ~hourly and on tab focus — reloading the
    // profile on it is the thrash we are guarding against.
    const setLine = authSrc.match(/IDENTITY_EVENTS\s*=\s*new Set\(\[([^\]]+)\]\)/);
    expect(setLine).not.toBeNull();
    expect(setLine![1]).not.toMatch(/TOKEN_REFRESHED/);
    expect(setLine![1]).not.toMatch(/PASSWORD_RECOVERY/);
  });

  test("handler early-returns for non-identity events before touching user/profile", () => {
    expect(authSrc).toMatch(/if\s*\(!IDENTITY_EVENTS\.has\(event\)\)\s*\{[\s\S]*?return;[\s\S]*?\}/);
  });

  test("loadProfile is only called when the user id actually changes", () => {
    // Guards against redundant profile refetches on same-user INITIAL_SESSION
    // (which fires on every tab re-focus).
    expect(authSrc).toMatch(/nextUser\.id\s*!==\s*lastUserId/);
  });
});

describe("AuthProvider — explicit hydration state machine", () => {
  test("exports the AuthStatus tri-state", () => {
    expect(authSrc).toMatch(/AuthStatus\s*=\s*"hydrating"\s*\|\s*"authenticated"\s*\|\s*"unauthenticated"/);
  });

  test("initial status is 'hydrating'", () => {
    expect(authSrc).toMatch(/useState<AuthStatus>\(\s*"hydrating"\s*\)/);
  });

  test("SIGNED_OUT transitions status to 'unauthenticated'", () => {
    expect(authSrc).toMatch(/SIGNED_OUT[\s\S]{0,400}setStatus\("unauthenticated"\)/);
  });

  test("getSession() rejection falls closed to 'unauthenticated' (no infinite spinner)", () => {
    // The .catch on getSession() must set status → unauthenticated;
    // otherwise a boot-time network blip leaves the app stuck showing a
    // spinner forever (previously setLoading(false) only ran on success).
    expect(authSrc).toMatch(/\.catch\(\([^)]*\)\s*=>\s*\{[\s\S]*?setStatus\("unauthenticated"\)[\s\S]*?\}\)/);
  });

  test("getSession() does not clobber a session already resolved by onAuthStateChange", () => {
    // The `hydrated` flag prevents the getSession() resolution from
    // overwriting state that INITIAL_SESSION already populated.
    expect(authSrc).toMatch(/let hydrated = false/);
    expect(authSrc).toMatch(/if \(hydrated\) return/);
  });

  test("legacy `loading` boolean stays derived from status (back-compat)", () => {
    // AppGate and other callers still read `loading`; it must mean
    // "hydrating" specifically, not "any pending async".
    expect(authSrc).toMatch(/loading:\s*status\s*===\s*"hydrating"/);
  });
});

describe("Route guard contract (AppGate)", () => {
  const appGate = readFileSync(resolve(__dirname, "../../src/routes/app.tsx"), "utf8");

  test("does not redirect while auth is still hydrating", () => {
    // Must short-circuit on `loading` BEFORE the !user redirect. Without
    // this the guard bounces the user to /login during boot.
    expect(appGate).toMatch(/if\s*\(loading\)\s*return;[\s\S]{0,120}if\s*\(!user\)/);
  });

  test("uses the loading flag from useAuth, not a hand-rolled timeout", () => {
    expect(appGate).toMatch(/useAuth\(\)/);
    expect(appGate).not.toMatch(/setTimeout\([^)]*nav\(/);
  });
});
