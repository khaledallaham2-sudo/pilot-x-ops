// Regression: fresh user onboarding must not be blocked by billing triggers.
//
// Root cause we're locking in a test for: the seat-limit and active-AI-agent
// enforcement triggers used to call `billing_effective_entitlement`, which
// requires the caller to already be a member of the org. During
// `create_organization()` the very first `organization_members` insert is
// the founding owner — they aren't a member yet — so the RPC raised
// "Not authorized for organization" and aborted the entire transaction.
// The fix routes trigger-time lookups through
// `billing_effective_entitlement_internal`, which skips the membership
// gate (safe: it is REVOKEd from anon/authenticated and only reachable
// from SECURITY DEFINER triggers).

import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const migrationDir = resolve(__dirname, "../../supabase/migrations");

function readAllMigrations(): string {
  const fs = require("node:fs") as typeof import("node:fs");
  const files = fs.readdirSync(migrationDir).filter((f: string) => f.endsWith(".sql")).sort();
  return files.map((f: string) => readFileSync(resolve(migrationDir, f), "utf8")).join("\n---\n");
}

describe("onboarding · billing triggers must not gate the founding member insert", () => {
  const sql = readAllMigrations();

  test("an internal, non-auth-gated entitlement resolver exists", () => {
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION\s+public\.billing_effective_entitlement_internal/i);
  });

  test("the internal resolver is not exposed to anon/authenticated", () => {
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.billing_effective_entitlement_internal[\s\S]*?FROM[^;]*(anon|authenticated)/i);
  });

  test("the latest team-seat trigger definition uses the internal resolver", () => {
    // Grab the last CREATE OR REPLACE of the trigger fn — that's the effective one.
    const matches = [...sql.matchAll(/CREATE OR REPLACE FUNCTION\s+public\.tg_enforce_team_seat_limit[\s\S]*?\$\$;/gi)];
    expect(matches.length).toBeGreaterThan(0);
    const latest = matches[matches.length - 1][0];
    expect(latest).toContain("billing_effective_entitlement_internal");
    expect(latest).not.toMatch(/billing_effective_entitlement\s*\(/);
  });

  test("the latest active-AI-agent trigger definition uses the internal resolver", () => {
    const matches = [...sql.matchAll(/CREATE OR REPLACE FUNCTION\s+public\.tg_enforce_active_ai_agents_limit[\s\S]*?\$\$;/gi)];
    expect(matches.length).toBeGreaterThan(0);
    const latest = matches[matches.length - 1][0];
    expect(latest).toContain("billing_effective_entitlement_internal");
    expect(latest).not.toMatch(/billing_effective_entitlement\s*\(/);
  });

  test("brand-new organizations still get a default 'internal' subscription (no Stripe required)", () => {
    expect(sql).toMatch(/tg_organizations_default_subscription/);
    expect(sql).toMatch(/plan_id[^;]*billing_plans[^;]*code\s*=\s*'internal'/i);
  });
});
