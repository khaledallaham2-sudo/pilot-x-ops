/**
 * Phase 4 Customer Portal — security regression tests.
 *
 * These tests verify security invariants in the portal source code without
 * requiring a live database. They guard against regressions in:
 *   - Cross-customer / cross-org isolation
 *   - Magic-link single-use + generic response
 *   - Customer-safe message visibility (internal note exclusion)
 *   - Ticket comment visibility (internal comment exclusion)
 *   - Public knowledge filtering (draft/internal/archived exclusion)
 *   - Portal AI public-only knowledge enforcement
 *   - Session revocation / expiration checks
 *   - Cookie security flags
 *   - Sitemap private-content exclusion
 */
import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(import.meta.dir, "..", "..", "src");
function read(rel: string): string {
  return readFileSync(join(SRC, rel), "utf-8");
}

// ─── Magic-link security ───────────────────────────────────────────────────

const REQ = read("routes/api.public.portal.magic-link.request.ts");
const VERIFY = read("routes/api.public.portal.magic-link.verify.ts");
const PORTAL_SERVER = read("lib/portal/portal.server.ts");

test("magic-link request returns a GENERIC response (no existence leak)", () => {
  // The handler must use a single GENERIC constant and return it for all
  // outcomes (customer found, not found, org disabled, rate-limited).
  expect(REQ).toMatch(/const GENERIC/);
  // Count occurrences of `return json(GENERIC)` — should be multiple (all paths).
  const matches = REQ.match(/return json\(GENERIC\)/g);
  expect(matches?.length ?? 0).toBeGreaterThanOrEqual(3);
});

test("magic-link token is hashed before storage (raw token never stored)", () => {
  expect(REQ).toMatch(/token_hash:\s*hashToken\(token\)/);
  // Must NOT store the raw token directly.
  expect(REQ).not.toMatch(/token_hash:\s*token\b/);
});

test("magic-link verify checks consumed_at (single-use)", () => {
  expect(VERIFY).toMatch(/consumed_at/);
  expect(VERIFY).toMatch(/invalid_or_expired/);
});

test("magic-link verify checks expiration", () => {
  expect(VERIFY).toMatch(/expires_at/);
  expect(VERIFY).toMatch(/getTime\(\)\s*<=\s*Date\.now\(\)/);
});

test("magic-link verify marks consumed atomically with .is(consumed_at, null)", () => {
  // The UPDATE must include `.is("consumed_at", null)` so a concurrent verify
  // racing on the same token only affects zero rows (the second sees consumed_at set).
  expect(VERIFY).toMatch(/\.is\(["']consumed_at["'],\s*null\)/);
});

test("magic-link verify is org-scoped (cross-org link rejected)", () => {
  // The lookup filters by organization_id from the resolved portal slug,
  // so a token minted for Org A cannot verify under Org B's slug.
  expect(VERIFY).toMatch(/\.eq\(["']organization_id["'],\s*p\.organization_id\)/);
});

test("magic-link verify issues a FRESH session token (session fixation prevention)", () => {
  // A new sessionToken = mintToken() is created, not the magic-link token reused.
  expect(VERIFY).toMatch(/const sessionToken = mintToken\(\)/);
  expect(VERIFY).toMatch(/purpose:\s*["']session["']/);
});

test("magic-link token has high entropy (32 random bytes)", () => {
  expect(PORTAL_SERVER).toMatch(/randomBytes\(32\)/);
});

test("token comparison is constant-time", () => {
  expect(PORTAL_SERVER).toMatch(/timingSafeEqual/);
});

// ─── Portal session security ───────────────────────────────────────────────

test("session resolution checks consumed_at (revocation/logout)", () => {
  expect(PORTAL_SERVER).toMatch(/if \(data\.consumed_at\) return null/);
});

test("session resolution checks expiration", () => {
  expect(PORTAL_SERVER).toMatch(/expires_at/);
  expect(PORTAL_SERVER).toMatch(/getTime\(\)\s*<=\s*Date\.now\(\)/);
});

test("session resolution is org-bound (cross-org session rejected)", () => {
  expect(PORTAL_SERVER).toMatch(/\.eq\(["']organization_id["'],\s*organizationId\)/);
});

test("session cookie has HttpOnly + Secure + SameSite=Lax", () => {
  // Match the buildSessionCookie function body specifically.
  const fn = PORTAL_SERVER.match(/function buildSessionCookie[\s\S]*?return \[[\s\S]*?\]\.join/);
  expect(fn).not.toBeNull();
  expect(fn![0]).toContain("HttpOnly");
  expect(fn![0]).toContain("Secure");
  expect(fn![0]).toContain("SameSite=Lax");
});

test("logout revokes the server-side session row", () => {
  const logout = read("routes/api.public.portal.logout.ts");
  expect(logout).toMatch(/consumed_at.*new Date\(\)\.toISOString\(\)/);
  expect(logout).toMatch(/\.eq\(["']purpose["'],\s*["']session["']\)/);
});

// ─── Cross-customer isolation (data layer) ─────────────────────────────────

const DATA = read("lib/portal/portal-data.server.ts");

test("conversation list is scoped to session org AND customer", () => {
  expect(DATA).toMatch(/listPortalConversations[\s\S]*?\.eq\(["']organization_id["'],\s*session\.organizationId\)[\s\S]*?\.eq\(["']customer_id["'],\s*session\.customerId\)/);
});

test("conversation detail is scoped to session org AND customer", () => {
  expect(DATA).toMatch(/getPortalConversation[\s\S]*?\.eq\(["']organization_id["'],\s*session\.organizationId\)[\s\S]*?\.eq\(["']customer_id["'],\s*session\.customerId\)/);
});

test("ticket list is scoped to session org AND customer", () => {
  expect(DATA).toMatch(/listPortalTickets[\s\S]*?\.eq\(["']organization_id["'],\s*session\.organizationId\)[\s\S]*?\.eq\(["']customer_id["'],\s*session\.customerId\)/);
});

test("ticket detail is scoped to session org AND customer", () => {
  expect(DATA).toMatch(/getPortalTicket[\s\S]*?\.eq\(["']organization_id["'],\s*session\.organizationId\)[\s\S]*?\.eq\(["']customer_id["'],\s*session\.customerId\)/);
});

test("assertReplyable is scoped to session org AND customer and blocks closed", () => {
  expect(DATA).toMatch(/assertReplyable[\s\S]*?\.eq\(["']organization_id["'],\s*session\.organizationId\)[\s\S]*?\.eq\(["']customer_id["'],\s*session\.customerId\)/);
  expect(DATA).toMatch(/status === ["']closed["']/);
});

// ─── Customer-safe message visibility ──────────────────────────────────────

test("isMessageCustomerVisible is an ALLOW-LIST (not deny-list)", () => {
  // Allow-list: returns true only for known-safe kinds. Must explicitly handle
  // is_internal and must NOT default to visible for unknown kinds.
  expect(PORTAL_SERVER).toMatch(/isMessageCustomerVisible/);
  const fn = PORTAL_SERVER.match(/export function isMessageCustomerVisible[\s\S]*?\n}/);
  expect(fn).not.toBeNull();
  expect(fn![0]).toMatch(/is_internal/);
  expect(fn![0]).toMatch(/kind === ["']customer["']/);
  expect(fn![0]).toMatch(/kind === ["']agent["']/);
  expect(fn![0]).toMatch(/kind === ["']ai["']/);
  // Must NOT include 'note' or 'system' in the allow-list.
  expect(fn![0]).not.toMatch(/kind === ["']note["']/);
  expect(fn![0]).not.toMatch(/kind === ["']system["']/);
});

test("conversation detail uses isMessageCustomerVisible filter", () => {
  expect(DATA).toMatch(/isMessageCustomerVisible/);
});

// ─── Ticket comment visibility ─────────────────────────────────────────────

test("portal ticket comments filtered to visibility=customer AND is_internal=false", () => {
  // Defense in depth: both the visibility column and the is_internal flag.
  expect(DATA).toMatch(/\.eq\(["']visibility["'],\s*["']customer["']\)/);
  expect(DATA).toMatch(/\.eq\(["']is_internal["'],\s*false\)/);
});

// ─── Public knowledge security ─────────────────────────────────────────────

const KB_LIST = read("routes/api.public.portal.knowledge.ts");
const KB_SEARCH = read("routes/api.public.portal.knowledge.search.ts");
const KB_DETAIL = read("routes/api.public.portal.knowledge.$slug.ts");

test("knowledge list filters status=published AND visibility=public", () => {
  expect(KB_LIST).toMatch(/\.eq\(["']status["'],\s*["']published["']\)/);
  expect(KB_LIST).toMatch(/\.eq\(["']visibility["'],\s*["']public["']\)/);
});

test("knowledge search filters status=published AND visibility=public", () => {
  expect(KB_SEARCH).toMatch(/\.eq\(["']status["'],\s*["']published["']\)/);
  expect(KB_SEARCH).toMatch(/\.eq\(["']visibility["'],\s*["']public["']\)/);
});

test("knowledge detail filters status=published AND visibility=public", () => {
  expect(KB_DETAIL).toMatch(/\.eq\(["']status["'],\s*["']published["']\)/);
  expect(KB_DETAIL).toMatch(/\.eq\(["']visibility["'],\s*["']public["']\)/);
});

test("knowledge search escapes LIKE wildcards (no pattern injection)", () => {
  // % and _ must be escaped before interpolation into the ILIKE pattern.
  // Accepts either inline replace(/[%_]/g, ...) or the shared
  // escapePostgrestLikeValue helper from @/lib/postgrest-escape.
  expect(
    KB_SEARCH.match(/replace\(/) ||
    KB_SEARCH.match(/escapePostgrestLikeValue/)
  ).not.toBeNull();
});

test("knowledge search has a result limit", () => {
  expect(KB_SEARCH).toMatch(/\.limit\(\d+\)/);
});

test("knowledge search input is length-capped", () => {
  expect(KB_SEARCH).toMatch(/slice\(0,\s*200\)/);
});

// ─── Portal AI security ────────────────────────────────────────────────────

const PORTAL_AI = read("lib/portal/portal-ai.server.ts");
const AI_ROUTE = read("routes/api.public.portal.ai.ask.ts");

test("portal AI retrieves org-scoped knowledge", () => {
  expect(PORTAL_AI).toMatch(/_org:\s*ctx\.organizationId/);
});

test("portal AI hard-filters to public+published articles (not just relies on RPC)", () => {
  // After retrieving chunks, the code re-fetches articles and filters to
  // visibility=public AND status=published. This is the critical guard.
  expect(PORTAL_AI).toMatch(/\.eq\(["']visibility["'],\s*["']public["']\)/);
  expect(PORTAL_AI).toMatch(/\.eq\(["']status["'],\s*["']published["']\)/);
  expect(PORTAL_AI).toMatch(/publicChunks/);
});

test("portal AI does not expose internal knowledge in the prompt", () => {
  // The system prompt uses `kb`, which is built ONLY from publicChunks. Verify
  // the kb variable is derived from publicChunks and that no raw/internal
  // chunks variable is referenced in the prompt construction.
  const kbBuild = PORTAL_AI.match(/const kb = publicChunks[\s\S]*?\.join\(["']\\n\\n["']\)/);
  expect(kbBuild).not.toBeNull();
  // The system prompt references `kb`, not any raw/internal chunk array.
  const promptBlock = PORTAL_AI.match(/const systemPrompt = [\s\S]*?STRICT JSON/);
  expect(promptBlock).not.toBeNull();
  expect(promptBlock![0]).toContain("${kb}");
  // Must not reference any unfiltered chunks array in the prompt.
  expect(promptBlock![0]).not.toMatch(/\bchunks\b/);
});

test("portal AI route enforces authentication when ai_assistant_public is false", () => {
  expect(AI_ROUTE).toMatch(/ai_assistant_public/);
  expect(AI_ROUTE).toMatch(/authenticated:\s*false/);
});

test("portal AI route rate-limits per customer (authenticated) and per IP (anon)", () => {
  expect(AI_ROUTE).toMatch(/ai_ask/);
  expect(AI_ROUTE).toMatch(/session\.customerId/);
  expect(AI_ROUTE).toMatch(/ipHash/);
});

test("portal AI input is length-capped (no unbounded prompt)", () => {
  expect(AI_ROUTE).toMatch(/max\(2000\)/);
  expect(PORTAL_AI).toMatch(/slice\(0,\s*2000\)/);
});

test("portal AI knowledge gaps are org-scoped", () => {
  expect(PORTAL_AI).toMatch(/knowledge_gaps[\s\S]*?organization_id:\s*ctx\.organizationId/);
});

// ─── Sitemap security ──────────────────────────────────────────────────────

const SITEMAP = read("routes/sitemap[.]xml.ts");

test("sitemap only includes portals with enabled=true AND allow_public_indexing=true", () => {
  expect(SITEMAP).toMatch(/\.eq\(["']enabled["'],\s*true\)/);
  expect(SITEMAP).toMatch(/\.eq\(["']allow_public_indexing["'],\s*true\)/);
});

test("sitemap only includes public+published articles", () => {
  expect(SITEMAP).toMatch(/\.eq\(["']visibility["'],\s*["']public["']\)/);
  expect(SITEMAP).toMatch(/\.eq\(["']status["'],\s*["']published["']\)/);
});

test("sitemap does not emit customer PII (only slugs/titles/timestamps)", () => {
  // The articles select must not include body, excerpt-full, or customer fields.
  const selectMatch = SITEMAP.match(/knowledge_articles[\s\S]*?\.select\(["']([^"']+)["']\)/);
  expect(selectMatch).not.toBeNull();
  expect(selectMatch![1]).not.toMatch(/\bbody\b/);
  expect(selectMatch![1]).not.toMatch(/customer/);
});

// ─── Support request security ──────────────────────────────────────────────

const SR = read("routes/api.public.portal.support-request.ts");

test("support request derives org+customer from session, not body", () => {
  // The body schema only has slug, subject, body, priority — no org_id or customer_id.
  expect(SR).toMatch(/slug:\s*z\.string/);
  expect(SR).toMatch(/subject:\s*z\.string/);
  expect(SR).toMatch(/body:\s*z\.string/);
  // No org_id/customer_id accepted from the client.
  expect(SR).not.toMatch(/organization_id.*z\./);
  expect(SR).not.toMatch(/customer_id.*z\./);
});

test("support request conversation insert uses session.organizationId + session.customerId", () => {
  expect(SR).toMatch(/organization_id:\s*session\.organizationId/);
  expect(SR).toMatch(/customer_id:\s*session\.customerId/);
});

test("support request notifications target only the session org's managers", () => {
  expect(SR).toMatch(/organization_members[\s\S]*?\.eq\(["']organization_id["'],\s*session\.organizationId\)/);
  expect(SR).toMatch(/role.*owner.*admin.*manager|owner.*manager.*admin/);
});

// ─── Rate limiting coverage ────────────────────────────────────────────────

test("magic-link request is rate-limited (per IP and per email+slug)", () => {
  expect(REQ).toMatch(/magic_link_request/);
  expect(REQ).toMatch(/req:ip:/);
  expect(REQ).toMatch(/req:email:/);
});

test("magic-link verify is rate-limited (per IP)", () => {
  expect(VERIFY).toMatch(/magic_link_verify/);
});

test("portal reply is rate-limited", () => {
  const reply = read("routes/api.public.portal.conversations.$id.ts");
  expect(reply).toMatch(/"reply"/);
  expect(reply).toMatch(/consumeRate/);
});

test("support request is rate-limited", () => {
  expect(SR).toMatch(/"support_request"/);
  expect(SR).toMatch(/consumeRate/);
});

test("portal AI is rate-limited", () => {
  expect(AI_ROUTE).toMatch(/"ai_ask"/);
});
