// Regression: customer creation was silently failing because the
// `tg_emit_customer_events` trigger referenced `NEW.name`, but the
// `customers` table column is `full_name`. Every INSERT raised
// `record "new" has no field "name"`, rolled back the transaction,
// and the Dialog stayed open with no row created.

import { describe, expect, test } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

const migrationDir = resolve(__dirname, "../../supabase/migrations");

function latestTriggerBody(): string {
  const files = readdirSync(migrationDir).filter((f) => f.endsWith(".sql")).sort();
  // Walk migrations newest-first and return the first file that redefines the trigger fn.
  for (const f of [...files].reverse()) {
    const sql = readFileSync(resolve(migrationDir, f), "utf8");
    const m = sql.match(
      /CREATE OR REPLACE FUNCTION\s+public\.tg_emit_customer_events[\s\S]*?(?:\$function\$|\$\$)\s*;/i,
    );
    if (m) return m[0];
  }
  throw new Error("trigger definition not found in any migration");
}

describe("customers · event trigger references real columns", () => {
  const body = latestTriggerBody();

  test("uses NEW.full_name (the real column)", () => {
    expect(body).toMatch(/NEW\.full_name/);
  });

  test("does not reference the non-existent NEW.name field", () => {
    expect(body).not.toMatch(/NEW\.name\b/);
  });
});
