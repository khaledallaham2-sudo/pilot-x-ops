// Regression: customer creation was silently failing because the
// `tg_emit_customer_events` trigger referenced `NEW.name`, but the
// `customers` table column is `full_name`. Every INSERT raised
// `record "new" has no field "name"`, rolled back the transaction,
// and the Dialog stayed open with no row created.
//
// This test asserts the fix lives in a migration — the trigger body
// references `full_name` and does NOT reference the bare `NEW.name`.

import { describe, expect, test } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

const migrationDir = resolve(__dirname, "../../supabase/migrations");

function latestTriggerBody(): string {
  const files = readdirSync(migrationDir).filter((f) => f.endsWith(".sql")).sort();
  const combined = files.map((f) => readFileSync(resolve(migrationDir, f), "utf8")).join("\n---\n");
  const matches = [...combined.matchAll(
    /CREATE OR REPLACE FUNCTION\s+public\.tg_emit_customer_events[\s\S]*?\$function\$;?/gi,
  )];
  expect(matches.length).toBeGreaterThan(0);
  return matches.at(-1)![0];
}

describe("customers · event trigger references real columns", () => {
  const body = latestTriggerBody();

  test("uses NEW.full_name (the real column)", () => {
    expect(body).toMatch(/NEW\.full_name/);
  });

  test("does not reference the non-existent NEW.name field", () => {
    // Reject `NEW.name` as a bare property access (allow `NEW.full_name`, etc.).
    expect(body).not.toMatch(/NEW\.name\b/);
  });
});
