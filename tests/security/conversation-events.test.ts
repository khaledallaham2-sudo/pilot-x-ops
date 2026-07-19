/**
 * P1 regression: every conversation_events insert must use `event_type`,
 * never `kind`. The `kind` column belongs to messages/ai_interactions, not
 * conversation_events. Earlier the escalate() helper inserted `kind: "ai_escalated"`
 * which silently failed (column does not exist → PostgREST returns the row's
 * other fields but drops event_type, OR errors depending on supabase-js version).
 *
 * This test scans the source to prevent regression without needing a DB.
 */
import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SRC_ROOT = join(import.meta.dir, "..", "..", "src");

/** Extract every `conversation_events` insert block from a TS source file. */
function conversationEventInserts(source: string): string[] {
  const blocks: string[] = [];
  // Match `from("conversation_events").insert({...})` capturing the object body.
  const re =
    /conversation_events["']?\s*\)\s*\.insert\s*\(\s*\{([\s\S]*?)\}\s*(?:as[^)]*?)?\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source)) !== null) {
    blocks.push(m[1]);
  }
  return blocks;
}

const FILES_TO_SCAN = [
  "lib/ai/ai.functions.ts",
  "lib/chat/widget-ai.server.ts",
];

test("every conversation_events insert uses event_type, never kind", () => {
  const violations: string[] = [];
  for (const rel of FILES_TO_SCAN) {
    const abs = join(SRC_ROOT, rel);
    let src: string;
    try {
      src = readFileSync(abs, "utf-8");
    } catch {
      continue;
    }
    for (const block of conversationEventInserts(src)) {
      // `kind:` as an object key inside a conversation_events insert is the bug.
      if (/^\s*kind\s*:/m.test(block) || /\n\s*kind\s*:/.test(block)) {
        violations.push(`${rel}: found 'kind:' in conversation_events insert block:\n${block}`);
      }
      // Must contain event_type
      if (!/event_type\s*:/.test(block)) {
        violations.push(`${rel}: conversation_events insert missing 'event_type':\n${block}`);
      }
    }
  }
  expect(violations).toEqual([]);
});

test("conversation_events insert type uses event_type (DB types sanity)", () => {
  const types = readFileSync(
    join(SRC_ROOT, "integrations/supabase/types.ts"),
    "utf-8",
  );
  // Locate the conversation_events Insert block and assert key set.
  const m = types.match(
    /conversation_events:\s*\{[\s\S]*?Insert:\s*\{([\s\S]*?)\n\s*\}/,
  );
  expect(m).not.toBeNull();
  const insertBlock = m![1];
  expect(insertBlock).toContain("event_type: string");
  expect(insertBlock).not.toMatch(/^\s*kind\b/m);
});
