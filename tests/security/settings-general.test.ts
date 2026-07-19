// Regression: the Northstar demo strings must not reappear anywhere in the
// shipped app source, and Settings > General must be wired to the real
// current organization (not hardcoded placeholders).

import { describe, expect, test } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { resolve, join } from "node:path";

const srcDir = resolve(__dirname, "../../src");

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx|js|jsx|css|md)$/.test(entry)) out.push(full);
  }
  return out;
}

describe("northstar demo strings are fully removed", () => {
  const files = walk(srcDir);

  test("no source file references 'Northstar' or 'northstar.co'", () => {
    const offenders: string[] = [];
    for (const f of files) {
      const body = readFileSync(f, "utf8");
      if (/northstar/i.test(body)) offenders.push(f);
    }
    expect(offenders, `remove Northstar references from:\n${offenders.join("\n")}`).toEqual([]);
  });
});

describe("Settings > General is bound to the real organization", () => {
  const settings = readFileSync(resolve(srcDir, "routes/app.settings.tsx"), "utf8");

  test("no hardcoded workspace/website defaultValue placeholders remain", () => {
    // Old code used <Input defaultValue="Northstar Commerce" /> etc.
    // The wired form must not use defaultValue at all on General fields.
    expect(settings).not.toMatch(/defaultValue=["']Northstar/);
    expect(settings).not.toMatch(/defaultValue=["'][^"']*northstar/i);
  });

  test("reads the current organization from Supabase", () => {
    expect(settings).toMatch(/from\(["']organizations["']\)/);
    expect(settings).toMatch(/useCurrentOrg/);
  });

  test("persists edits with an authenticated update() call", () => {
    // The save handler must call supabase.from('organizations').update(...).eq('id', orgId).
    expect(settings).toMatch(/from\(["']organizations["']\)\s*\.update/s);
    expect(settings).toMatch(/\.eq\(["']id["'],\s*orgId\)/);
  });

  test("gates editing to owners and admins", () => {
    expect(settings).toMatch(/role\s*===\s*["']owner["']/);
    expect(settings).toMatch(/role\s*===\s*["']admin["']/);
  });
});
