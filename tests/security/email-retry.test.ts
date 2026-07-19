/**
 * P14: Email retry behavior regression.
 * The old retryEmailMessage deleted the failed message and returned {ok:true}.
 * The new version must preserve the message row and re-send via the provider.
 */
import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const FN_PATH = join(import.meta.dir, "..", "..", "src", "lib", "email", "email.functions.ts");
const SOURCE = readFileSync(FN_PATH, "utf-8");

test("retry no longer deletes the message", () => {
  // The old code called supabase.from("messages").delete().eq("id", msg.id)
  // inside retryEmailMessage. That pattern must be gone.
  // Find the retryEmailMessage handler region.
  const start = SOURCE.indexOf("export const retryEmailMessage");
  expect(start).toBeGreaterThan(-1);
  // Take a generous slice to cover the whole handler.
  const slice = SOURCE.slice(start, start + 8000);
  expect(slice).not.toMatch(/\.delete\(\)\s*\.eq\(["']id["'],\s*msg\.id\)/);
});

test("retry guards: only failed messages can be retried", () => {
  const start = SOURCE.indexOf("export const retryEmailMessage");
  const slice = SOURCE.slice(start, start + 8000);
  expect(slice).toMatch(/delivery_status\s*!==\s*["']failed["']/);
  expect(slice).toMatch(/Only failed messages can be retried/);
});

test("retry prevents re-sending already-delivered messages", () => {
  const start = SOURCE.indexOf("export const retryEmailMessage");
  const slice = SOURCE.slice(start, start + 8000);
  // The guard throws if status isn't 'failed' — so 'sent'/'delivered' can't be retried.
  expect(slice).toMatch(/throw new Error\(`Only failed messages can be retried/);
});

test("retry preserves history by updating the same row", () => {
  const start = SOURCE.indexOf("export const retryEmailMessage");
  const slice = SOURCE.slice(start, start + 8000);
  // On success it updates the SAME row id (msg.id) rather than inserting a new one.
  expect(slice).toMatch(/delivery_status:\s*["']sent["']/);
  expect(slice).toMatch(/\.eq\(["']id["'],\s*msg\.id\)/);
});

test("retry renews provider_message_id (fresh send to provider)", () => {
  const start = SOURCE.indexOf("export const retryEmailMessage");
  const slice = SOURCE.slice(start, start + 8000);
  expect(slice).toMatch(/makeMessageId\(orgId,\s*domain\)/);
});
