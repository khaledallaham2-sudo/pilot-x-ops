/**
 * Regression coverage for the password-recovery flow after the
 * onAuthStateChange identity-event allowlist was introduced.
 *
 * The concern: excluding PASSWORD_RECOVERY from IDENTITY_EVENTS must NOT
 * break the reset-password route. Supabase's recovery flow relies on:
 *
 *   1. When the user opens the reset link, supabase-js parses the token
 *      from the URL and establishes a (recovery-scoped) session. It
 *      dispatches INITIAL_SESSION (identity event — handled) and then
 *      PASSWORD_RECOVERY (non-identity — filtered).
 *   2. The reset-password route calls supabase.auth.updateUser({ password }),
 *      which requires the session to be present on the browser client.
 *
 * These pinning tests guarantee the contract so a future refactor cannot
 * accidentally drop the session for PASSWORD_RECOVERY or remove the reset
 * route.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const authSrc = readFileSync(resolve(__dirname, "../../src/lib/auth.tsx"), "utf8");
const resetSrc = readFileSync(resolve(__dirname, "../../src/routes/reset-password.tsx"), "utf8");
const forgotSrc = readFileSync(resolve(__dirname, "../../src/routes/forgot-password.tsx"), "utf8");

describe("Password recovery — AuthProvider still keeps session fresh", () => {
  test("PASSWORD_RECOVERY is intentionally excluded from IDENTITY_EVENTS", () => {
    const setLine = authSrc.match(/IDENTITY_EVENTS\s*=\s*new Set\(\[([^\]]+)\]\)/);
    expect(setLine).not.toBeNull();
    expect(setLine![1]).not.toMatch(/PASSWORD_RECOVERY/);
  });

  test("non-identity events (incl. PASSWORD_RECOVERY) still call setSession before returning", () => {
    // The filtered branch must still update the session object so any
    // bearer-token attacher that reads from context stays current. This is
    // what keeps `supabase.auth.updateUser({ password })` authorized on the
    // reset-password page after PASSWORD_RECOVERY fires.
    const branch = authSrc.match(/if\s*\(!IDENTITY_EVENTS\.has\(event\)\)\s*\{([\s\S]*?)\}/);
    expect(branch).not.toBeNull();
    expect(branch![1]).toMatch(/setSession\(s\)/);
    expect(branch![1]).toMatch(/return;/);
    // And explicitly does NOT reload the profile or mutate identity state.
    expect(branch![1]).not.toMatch(/loadProfile/);
    expect(branch![1]).not.toMatch(/setUser\(/);
    expect(branch![1]).not.toMatch(/setStatus\(/);
  });

  test("INITIAL_SESSION remains an identity event so the recovery session hydrates the user", () => {
    // Supabase parses the recovery token from the URL and emits
    // INITIAL_SESSION with a real session. If this event were filtered,
    // status would stay "hydrating"/"unauthenticated" and updateUser would
    // fail with "Auth session missing" on the reset-password route.
    const setLine = authSrc.match(/IDENTITY_EVENTS\s*=\s*new Set\(\[([^\]]+)\]\)/);
    expect(setLine![1]).toMatch(/INITIAL_SESSION/);
  });
});

describe("Password recovery — routes are wired end-to-end", () => {
  test("forgot-password sends the reset email to the /reset-password callback", () => {
    expect(forgotSrc).toMatch(/resetPasswordForEmail/);
    expect(forgotSrc).toMatch(/\/reset-password/);
  });

  test("reset-password route exists and calls updateUser with a password", () => {
    expect(resetSrc).toMatch(/createFileRoute\("\/reset-password"\)/);
    expect(resetSrc).toMatch(/supabase\.auth\.updateUser\(\{\s*password\s*\}\)/);
  });
});
