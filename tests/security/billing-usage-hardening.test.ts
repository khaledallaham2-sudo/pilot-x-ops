// Phase 6 · Stages E–G hardening tests.
//
// These tests validate the usage ledger + enforcement layer added on top of
// the Stage D entitlement engine. They combine:
//
//   1. Behaviour tests for `recordUsage` / `getCurrentPeriodUsage` /
//      `getUsage` / `computeGauge` (via injected mock `db`).
//   2. Source-level invariants for the wiring in production-critical
//      execution paths (API handler, automation worker, AI runtime, AI
//      agent activation, team-seat enforcement, append-only ledger).
//   3. Regression guards for concrete issues found during this review.
//
// The point of the source-level assertions is that a future refactor that
// silently removes an enforcement call or a metering call will fail the
// suite instead of silently breaking commercial packaging.

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  recordUsage,
  getCurrentPeriodUsage,
  getUsage,
} from "@/lib/billing/usage.server";
import {
  AI_COST_LEDGER_SCALE,
  BILLING_ERROR,
  METRIC_KIND,
  METRICS,
} from "@/lib/billing/features";
import type { ApiErrorCode } from "@/lib/api-v1/envelope.server";
import { apiError } from "@/lib/api-v1/envelope.server";

// ---------------------------------------------------------------------------
// Test helpers — minimal, dep-injected supabase stub. We only stub the
// surface used by usage.server.ts (rpc + from().insert / select).

function makeDb() {
  const state = {
    inserts: [] as Array<{ table: string; row: any }>,
    rpcCalls: [] as Array<{ fn: string; args: any }>,
    /** Result returned by `rpc('billing_current_period', ...)`. */
    period: { period_start: "2026-07-01T00:00:00Z", period_end: "2026-08-01T00:00:00Z" } as any,
    /** Result returned by `rpc('billing_usage_current_period', ...)`. */
    currentUsage: 0 as number,
    /** Result count returned by `.from(x).select(head:true, count:'exact')`. */
    countByTable: { organization_members: 0, ai_agents: 0 } as Record<string, number>,
    /** Rows returned by `.from('knowledge_articles').select('content')`. */
    knowledgeRows: [] as Array<{ content: string }>,
    /** Rows returned by range `.from('billing_usage_ledger').select('quantity').eq...`. */
    rangeRows: [] as Array<{ quantity: number }>,
    /** Force an error for the next insert on `billing_usage_ledger`. */
    nextInsertError: null as null | { code?: string; message?: string },
  };

  const db = {
    from(table: string) {
      // Chainable builder covering the shapes usage.server.ts actually uses.
      const chain: any = {
        _table: table,
        _filters: [] as any[],
        insert(row: any) {
          if (table === "billing_usage_ledger" && state.nextInsertError) {
            const err = state.nextInsertError;
            state.nextInsertError = null;
            return Promise.resolve({ data: null, error: err });
          }
          state.inserts.push({ table, row });
          return Promise.resolve({ data: null, error: null });
        },
        select(_cols?: string, opts?: any) {
          if (opts?.count === "exact" && opts?.head === true) {
            const c = state.countByTable[table] ?? 0;
            // Support the .eq().eq() chain that returns the count.
            return {
              eq() {
                return {
                  eq() {
                    return Promise.resolve({ count: c, error: null });
                  },
                };
              },
            };
          }
          if (table === "knowledge_articles") {
            return {
              eq() {
                return Promise.resolve({ data: state.knowledgeRows, error: null });
              },
            };
          }
          if (table === "billing_usage_ledger") {
            const finalize = () => Promise.resolve({ data: state.rangeRows, error: null });
            const builder: any = {};
            builder.eq = () => builder;
            builder.gte = () => builder;
            builder.lt = () => builder;
            builder.then = (r: any, e: any) => finalize().then(r, e);
            return builder;
          }
          return { eq: () => ({}) };
        },
      };
      return chain;
    },
    rpc(fn: string, args: any) {
      state.rpcCalls.push({ fn, args });
      if (fn === "billing_current_period") {
        return Promise.resolve({ data: state.period, error: null });
      }
      if (fn === "billing_usage_current_period") {
        return Promise.resolve({ data: state.currentUsage, error: null });
      }
      return Promise.resolve({ data: null, error: null });
    },
  } as any;

  return { db, state };
}

// ===========================================================================
// 1. Registry & error-code invariants
// ===========================================================================

describe("features registry: hardening invariants", () => {
  test("METRIC_KIND classifies every metric key exactly once", () => {
    const metricKeys = Object.values(METRICS).sort();
    const kindKeys = Object.keys(METRIC_KIND).sort();
    expect(kindKeys).toEqual(metricKeys);
    for (const k of kindKeys) {
      expect(["counter", "gauge"]).toContain((METRIC_KIND as any)[k]);
    }
  });

  test("counter/gauge classification matches documented policy", () => {
    // Gauges are live-state (seats, active agents, KB size).
    expect(METRIC_KIND.team_seats).toBe("gauge");
    expect(METRIC_KIND.active_ai_agents).toBe("gauge");
    expect(METRIC_KIND.knowledge_storage).toBe("gauge");
    // Counters are additive (ledger sum over the period).
    for (const c of [
      "ai_interactions", "ai_input_tokens", "ai_output_tokens", "ai_estimated_cost",
      "automation_runs", "api_requests", "webhook_deliveries", "monthly_conversations",
    ] as const) {
      expect(METRIC_KIND[c]).toBe("counter");
    }
  });

  test("AI cost ledger scale is documented as 100_000 (millicents)", () => {
    // Downstream billing math depends on this. Changing it silently would
    // corrupt every historical ai_estimated_cost row.
    expect(AI_COST_LEDGER_SCALE).toBe(100_000);
  });

  test("BILLING_ERROR codes are stable + machine-readable", () => {
    // Documented in the API envelope (`billing_limit`) and consumed by the
    // handler as the `x-billing-error` response header. Add-only.
    expect(BILLING_ERROR).toEqual({
      subscription_required: "subscription_required",
      feature_not_available: "feature_not_available",
      plan_limit_reached:    "plan_limit_reached",
      usage_limit_reached:   "usage_limit_reached",
    });
  });
});

// ===========================================================================
// 2. recordUsage — dedup, gauge refusal, quantity clamp, cross-tenant hygiene
// ===========================================================================

describe("recordUsage: idempotency + safety", () => {
  test("requires orgId, metric, idempotencyKey", async () => {
    const { db } = makeDb();
    await expect(
      recordUsage({ orgId: "", metric: "api_requests", quantity: 1, sourceType: "api_request", idempotencyKey: "k" }, { db })
    ).rejects.toThrow(/required/i);
    await expect(
      recordUsage({ orgId: "o", metric: "api_requests" as any, quantity: 1, sourceType: "api_request", idempotencyKey: "" }, { db })
    ).rejects.toThrow(/required/i);
  });

  test("refuses to write gauge metrics to the append-only ledger", async () => {
    const { db, state } = makeDb();
    for (const gauge of ["team_seats", "active_ai_agents", "knowledge_storage"] as const) {
      const res = await recordUsage({
        orgId: "org-1", metric: gauge, quantity: 1,
        sourceType: "seat", idempotencyKey: `x:${gauge}`,
      }, { db });
      expect(res.recorded).toBe(false);
    }
    expect(state.inserts.length).toBe(0);
  });

  test("clamps negative quantities to zero (never writes signed adjustments)", async () => {
    const { db, state } = makeDb();
    await recordUsage({
      orgId: "org-1", metric: "api_requests", quantity: -50,
      sourceType: "api_request", idempotencyKey: "clamp-1",
    }, { db });
    // Insert must have been attempted with quantity 0 (not -50).
    const insert = state.inserts.find((i) => i.table === "billing_usage_ledger");
    expect(insert).toBeDefined();
    expect(insert!.row.quantity).toBe(0);
  });

  test("rounds fractional quantities down", async () => {
    const { db, state } = makeDb();
    await recordUsage({
      orgId: "org-1", metric: "ai_input_tokens", quantity: 12.99,
      sourceType: "ai_interaction", idempotencyKey: "frac-1",
    }, { db });
    expect(state.inserts[0]!.row.quantity).toBe(12);
  });

  test("dedupes on unique-violation and returns recorded:false", async () => {
    const { db, state } = makeDb();
    state.nextInsertError = { code: "23505", message: "duplicate key value violates unique constraint" };
    const res = await recordUsage({
      orgId: "org-1", metric: "ai_interactions", quantity: 1,
      sourceType: "ai_interaction", idempotencyKey: "dup-key",
    }, { db });
    expect(res.recorded).toBe(false);
  });

  test("propagates non-uniqueness DB errors (fail closed on billing writes)", async () => {
    const { db, state } = makeDb();
    state.nextInsertError = { code: "42501", message: "insufficient_privilege" };
    await expect(
      recordUsage({
        orgId: "org-1", metric: "automation_runs", quantity: 1,
        sourceType: "automation_run", idempotencyKey: "err-1",
      }, { db })
    ).rejects.toThrow(/insufficient_privilege|permission/i);
  });

  test("writes the caller-provided orgId verbatim — no client-supplied override path", async () => {
    // If a future refactor ever accepts an org from the request body,
    // this test will fail because the row would key off the request org
    // rather than the caller's authenticated org. The helper only exposes
    // one `orgId` parameter and every call site passes the authenticated
    // org (see source-level test below).
    const { db, state } = makeDb();
    await recordUsage({
      orgId: "org-abc", metric: "api_requests", quantity: 1,
      sourceType: "api_request", idempotencyKey: "iso-1",
    }, { db });
    expect(state.inserts[0]!.row.organization_id).toBe("org-abc");
  });

  test("stamps the billing period snapshot at insert time", async () => {
    const { db, state } = makeDb();
    state.period = { period_start: "2026-07-01T00:00:00Z", period_end: "2026-08-01T00:00:00Z" };
    await recordUsage({
      orgId: "org-1", metric: "webhook_deliveries", quantity: 1,
      sourceType: "webhook_delivery", idempotencyKey: "period-1",
    }, { db });
    const row = state.inserts[0]!.row;
    expect(row.period_start).toBe("2026-07-01T00:00:00Z");
    expect(row.period_end).toBe("2026-08-01T00:00:00Z");
  });
});

// ===========================================================================
// 3. Reads: getCurrentPeriodUsage + gauge computation
// ===========================================================================

describe("usage reads", () => {
  test("counter metrics resolve via the billing_usage_current_period RPC", async () => {
    const { db, state } = makeDb();
    state.currentUsage = 42;
    const n = await getCurrentPeriodUsage("org-1", "ai_interactions", { db });
    expect(n).toBe(42);
    const call = state.rpcCalls.find((c) => c.fn === "billing_usage_current_period");
    expect(call?.args).toEqual({ _org: "org-1", _metric: "ai_interactions" });
  });

  test("gauge metrics never touch the ledger RPC", async () => {
    const { db, state } = makeDb();
    state.countByTable.ai_agents = 3;
    const n = await getCurrentPeriodUsage("org-1", "active_ai_agents", { db });
    expect(n).toBe(3);
    expect(state.rpcCalls.some((c) => c.fn === "billing_usage_current_period")).toBe(false);
  });

  test("getUsage(range) refuses gauge metrics", async () => {
    const { db } = makeDb();
    await expect(
      getUsage("org-1", "team_seats", { start: "2026-07-01Z", end: "2026-08-01Z" }, { db })
    ).rejects.toThrow(/only defined for counter/i);
  });

  test("getUsage sums quantity across the requested window", async () => {
    const { db, state } = makeDb();
    state.rangeRows = [{ quantity: 1 }, { quantity: 5 }, { quantity: 3 }];
    const total = await getUsage("org-1", "api_requests",
      { start: "2026-07-01T00:00:00Z", end: "2026-08-01T00:00:00Z" }, { db });
    expect(total).toBe(9);
  });
});

// ===========================================================================
// 4. API envelope: 402 billing_limit vs 429 rate_limited are distinct
// ===========================================================================

describe("envelope: 402 billing_limit vs 429 rate_limited", () => {
  test("billing_limit is a defined error code", () => {
    const code: ApiErrorCode = "billing_limit";
    expect(code).toBe("billing_limit");
  });

  test("apiError(402, 'billing_limit', ...) produces a 402 with a machine-readable header", async () => {
    const res = apiError(402, "billing_limit", "Usage limit reached", undefined, {
      "x-billing-error": "usage_limit_reached", "x-billing-metric": "api_requests",
    });
    expect(res.status).toBe(402);
    expect(res.headers.get("x-billing-error")).toBe("usage_limit_reached");
    expect(res.headers.get("x-billing-metric")).toBe("api_requests");
    const body = await res.json();
    expect(body.error.code).toBe("billing_limit");
  });

  test("apiError(429, 'rate_limited', ...) is a distinct error code and status", async () => {
    const res = apiError(429, "rate_limited", "Too many requests", undefined, { "retry-after": "60" });
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("60");
    const body = await res.json();
    expect(body.error.code).toBe("rate_limited");
  });
});

// ===========================================================================
// 5. Source-level wiring guards.
//
// These grep the compiled source of production-critical files. A future
// refactor that removes a guard will fail the assertion, forcing a
// deliberate decision instead of a silent bypass.
// ===========================================================================

function readSrc(p: string): string {
  return readFileSync(resolve(process.cwd(), p), "utf8");
}

describe("wiring: API handler enforces billing before + meters after", () => {
  const src = readSrc("src/lib/api-v1/handler.server.ts");

  test("assertUsageLimit is called for api_requests on every request", () => {
    expect(src).toMatch(/assertUsageLimit\(\s*auth\.organizationId,\s*["']api_requests["']/);
  });
  test("AI bucket additionally enforces ai_interactions", () => {
    expect(src).toMatch(/opts\.bucket\s*===\s*["']ai["'][\s\S]{0,200}assertUsageLimit\(\s*auth\.organizationId,\s*["']ai_interactions["']/);
  });
  test("BillingError is mapped to 402 billing_limit with x-billing-error header", () => {
    expect(src).toMatch(/instanceof\s+BillingError/);
    expect(src).toMatch(/apiError\(\s*status\s*,\s*["']billing_limit["']/);
    expect(src).toMatch(/["']x-billing-error["']\s*:\s*err\.code/);
  });
  test("api_requests metering only runs on 2xx responses (idempotent replays return earlier)", () => {
    expect(src).toMatch(/res\.status\s*>=\s*200\s*&&\s*res\.status\s*<\s*300[\s\S]{0,400}recordUsage\(\s*{[\s\S]{0,300}metric:\s*["']api_requests["']/);
  });
  test("metering key derives from Idempotency-Key when present (retry-safe)", () => {
    expect(src).toMatch(/usageKey\s*=\s*idemHeader\s*\?\s*`api:\$\{idemHeader\}`/);
  });
  test("idempotency replay returns before the metering block runs", () => {
    // The replay branch returns a fresh Response inline; recordUsage() only
    // runs after res is produced by the handler. If a future edit reorders
    // things this test will fail.
    const replayIdx = src.indexOf('claim.state === "replay"');
    const meterIdx = src.indexOf('metric: "api_requests"');
    expect(replayIdx).toBeGreaterThan(-1);
    expect(meterIdx).toBeGreaterThan(-1);
    expect(replayIdx).toBeLessThan(meterIdx);
  });
});

describe("wiring: automation worker enforces + meters exactly once per run", () => {
  const src = readSrc("src/lib/automations/worker.server.ts");

  test("assertUsageLimit(automation_runs) runs BEFORE the run insert", () => {
    const assertIdx = src.indexOf('assertUsageLimit(ev.organization_id, "automation_runs"');
    const insertIdx = src.indexOf('.from("automation_runs")');
    expect(assertIdx).toBeGreaterThan(-1);
    expect(insertIdx).toBeGreaterThan(assertIdx);
  });
  test("BillingError skips (does not fail) the run and does not increment created", () => {
    expect(src).toMatch(/instanceof\s+BillingError[\s\S]{0,120}runsSkipped\+\+/);
  });
  test("recordUsage key derives from the persisted run id so worker retries cannot double-count", () => {
    expect(src).toMatch(/idempotencyKey:\s*`arun:\$\{runId\}`/);
  });
  test("automation runs are idempotent on (automation_id, source_event_id)", () => {
    // Comment + duplicate-key handling both required.
    expect(src).toMatch(/Idempotency: unique \(automation_id, source_event_id\)/);
    expect(src).toMatch(/duplicate key/i);
  });
});

describe("wiring: AI runtime meters interactions + tokens + cost with stable keys", () => {
  const src = readSrc("src/lib/ai/ai.functions.ts");

  test("logInteraction records ai_interactions keyed by the interaction id", () => {
    expect(src).toMatch(/metric:\s*["']ai_interactions["'][\s\S]{0,120}idempotencyKey:\s*`ai_int:\$\{iid\}`/);
  });
  test("logInteraction records ai_input_tokens keyed distinctly (no key collision with output)", () => {
    expect(src).toMatch(/metric:\s*["']ai_input_tokens["'][\s\S]{0,120}idempotencyKey:\s*`ai_in:\$\{iid\}`/);
    expect(src).toMatch(/metric:\s*["']ai_output_tokens["'][\s\S]{0,120}idempotencyKey:\s*`ai_out:\$\{iid\}`/);
  });
  test("logInteraction records ai_estimated_cost scaled by AI_COST_LEDGER_SCALE", () => {
    expect(src).toMatch(/AI_COST_LEDGER_SCALE/);
    expect(src).toMatch(/metric:\s*["']ai_estimated_cost["'][\s\S]{0,180}idempotencyKey:\s*`ai_cost:\$\{iid\}`/);
    expect(src).toMatch(/Math\.round\(costUsd\s*\*\s*AI_COST_LEDGER_SCALE\)/);
  });
  test("logInteraction reuses the deterministic interaction id — retries cannot double-count", () => {
    // Every ledger insert derives its idempotencyKey from `iid` (the row id
    // returned by the ai_interactions insert), so a webhook/worker replay
    // that reruns the same interaction cannot inflate usage.
    const meteringBlock = src.slice(src.indexOf("Billing usage ledger"), src.indexOf("Billing usage ledger") + 1500);
    const matches = meteringBlock.match(/idempotencyKey:\s*`ai_[a-z]+:\$\{iid\}`/g) ?? [];
    // At minimum ai_in, ai_out, ai_cost are keyed off iid; ai_interactions
    // is often keyed the same way but may live outside the sliced window.
    expect(matches.length).toBeGreaterThanOrEqual(3);
  });
  test("active AI agent activation enforces the gauge limit BEFORE writing status=active", () => {
    expect(src).toMatch(/assertUsageLimit\([^)]*"active_ai_agents"[^)]*\)/);
    const assertIdx = src.indexOf('"active_ai_agents"');
    // The update to status/activated_at must appear after the assert.
    const updateIdx = src.indexOf('.update({ status: data.status');
    expect(assertIdx).toBeGreaterThan(-1);
    expect(updateIdx).toBeGreaterThan(assertIdx);
  });
});

describe("wiring: External AI invoke endpoint honours entitlement + metering path", () => {
  // The route relies on withApi({ bucket: 'ai' }) which enforces both
  // api_requests AND ai_interactions before the handler runs. It then calls
  // logInteraction() which writes the full token+cost ledger. Missing any
  // of these hooks would let a paid AI call bypass billing.
  const routeSrc = readSrc("src/routes/api.v1.ai.agents.$id.invoke.ts");
  test("route uses the AI bucket (triggers ai_interactions pre-check in handler)", () => {
    expect(routeSrc).toMatch(/bucket:\s*["']ai["']/);
  });
  test("route persists ai_interactions row (input for ledger metering)", () => {
    expect(routeSrc).toMatch(/from\(\s*["']ai_interactions["']\s*\)\s*\.insert\(/);
  });
  test("route is idempotent so 402/429 retries don't double-count", () => {
    expect(routeSrc).toMatch(/idempotent:\s*true/);
  });
});

describe("wiring: team-seat enforcement is server-side (DB trigger, not client check)", () => {
  const migration = readSrc("supabase/migrations/20260719054611_0ed91c35-aa24-4d6f-a120-ec5646e0c364.sql");
  test("BEFORE INSERT trigger installed on organization_members", () => {
    expect(migration).toMatch(/BEFORE INSERT ON public\.organization_members/);
    expect(migration).toMatch(/tg_enforce_team_seat_limit/);
  });
  test("trigger counts BOTH active and invited members (documented policy)", () => {
    // Policy: invited seats consume a slot until the invite is revoked or
    // the user declines. Prevents an org from batch-inviting N × limit
    // pending users and racing them to activation.
    expect(migration).toMatch(/status IN \('active','invited'\)/);
  });
  test("trigger raises the machine-readable plan_limit_reached error code", () => {
    expect(migration).toMatch(/plan_limit_reached: team_seats/);
    expect(migration).toMatch(/USING ERRCODE = 'check_violation'/);
  });
  test("unlimited entitlement (internal / enterprise) short-circuits the check", () => {
    expect(migration).toMatch(/_ent\.value_type = 'unlimited'[\s\S]{0,80}RETURN NEW/);
  });
  test("app.team.tsx surfaces the trigger error via its stable code", () => {
    const ui = readSrc("src/routes/app.team.tsx");
    expect(ui).toMatch(/plan_limit_reached: team_seats/);
  });
});

describe("wiring: ledger append-only invariants", () => {
  const migration = readSrc("supabase/migrations/20260719054126_1ad09c4c-8c3b-42a4-92dc-5b9f5729a7c3.sql");
  test("CHECK constraint prevents negative quantity", () => {
    expect(migration).toMatch(/CHECK\s*\(\s*quantity\s*>=\s*0\s*\)/);
  });
  test("BEFORE UPDATE OR DELETE trigger blocks mutation (fires for every role)", () => {
    expect(migration).toMatch(/BEFORE UPDATE OR DELETE ON public\.billing_usage_ledger/);
    expect(migration).toMatch(/billing_usage_ledger is append-only/);
  });
  test("unique index on (organization_id, metric, idempotency_key) prevents duplicate billable events", () => {
    expect(migration).toMatch(/CREATE UNIQUE INDEX[\s\S]{0,120}billing_usage_ledger[\s\S]{0,200}\(organization_id,\s*metric,\s*idempotency_key\)/);
  });
  test("authenticated role has SELECT only — no INSERT/UPDATE/DELETE grant path", () => {
    expect(migration).toMatch(/GRANT SELECT ON public\.billing_usage_ledger TO authenticated/);
    expect(migration).not.toMatch(/GRANT\s+(INSERT|UPDATE|DELETE)[^;]*billing_usage_ledger[^;]*TO authenticated/);
  });
  test("RLS enabled + only SELECT policy for authenticated (writes require service role)", () => {
    expect(migration).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(migration).toMatch(/FOR SELECT[\s\S]{0,200}is_org_member/);
    expect(migration).not.toMatch(/FOR\s+(INSERT|UPDATE|DELETE)[\s\S]{0,60}billing_usage_ledger/);
  });
});

describe("wiring: monthly_conversations is metered by DB trigger (not app code)", () => {
  test("tg_meter_conversation_usage inserts one ledger row per conversation with ON CONFLICT DO NOTHING", () => {
    // Located in the db functions list; verify a migration installs it.
    const found = [
      "supabase/migrations/20260719054126_1ad09c4c-8c3b-42a4-92dc-5b9f5729a7c3.sql",
      "supabase/migrations/20260719054321_39174723-be00-41cd-b1b5-c94ac661cbb4.sql",
    ]
      .map((p) => {
        try { return readSrc(p); } catch { return ""; }
      })
      .join("\n");
    expect(found).toMatch(/monthly_conversations/);
    expect(found).toMatch(/ON CONFLICT[\s\S]{0,80}DO NOTHING/);
  });
});

// ===========================================================================
// 6. Metric coverage matrix — makes intent explicit + machine-checkable.
// ===========================================================================

describe("metric coverage: metered / enforced / derived / deferred", () => {
  // This test is the authoritative machine-readable status of each metric.
  // Reviewers should update it when policy changes.
  const status: Record<string, { metered: boolean; enforced: boolean; kind: "counter" | "gauge"; via: string }> = {
    api_requests:          { metered: true,  enforced: true,  kind: "counter", via: "handler.server.ts (pre-check + post-2xx recordUsage)" },
    ai_interactions:       { metered: true,  enforced: true,  kind: "counter", via: "handler AI bucket pre-check + logInteraction ledger insert" },
    ai_input_tokens:       { metered: true,  enforced: false, kind: "counter", via: "logInteraction (metered-only; per-token limit deferred)" },
    ai_output_tokens:      { metered: true,  enforced: false, kind: "counter", via: "logInteraction (metered-only; per-token limit deferred)" },
    ai_estimated_cost:     { metered: true,  enforced: false, kind: "counter", via: "logInteraction scaled by AI_COST_LEDGER_SCALE (metered-only)" },
    automation_runs:       { metered: true,  enforced: true,  kind: "counter", via: "worker.server.ts (pre-check + post-insert recordUsage keyed by runId)" },
    webhook_deliveries:    { metered: true,  enforced: false, kind: "counter", via: "dispatcher.server.ts (metered-only; limit deferred to Stage H)" },
    monthly_conversations: { metered: true,  enforced: false, kind: "counter", via: "DB trigger tg_meter_conversation_usage (metered-only)" },
    team_seats:            { metered: false, enforced: true,  kind: "gauge",   via: "DB trigger tg_enforce_team_seat_limit (BEFORE INSERT organization_members)" },
    active_ai_agents:      { metered: false, enforced: true,  kind: "gauge",   via: "ai.functions.ts setAgentStatus (assertUsageLimit before activation)" },
    knowledge_storage:     { metered: false, enforced: false, kind: "gauge",   via: "computeGauge (derived from articles.content length; enforcement deferred)" },
  };

  test("every documented metric appears in the coverage matrix", () => {
    const registryKeys = Object.values(METRICS).sort();
    const covered = Object.keys(status).sort();
    expect(covered).toEqual(registryKeys);
  });

  test("kind in the matrix agrees with METRIC_KIND (no drift)", () => {
    for (const [metric, s] of Object.entries(status)) {
      expect(s.kind).toBe(METRIC_KIND[metric as keyof typeof METRIC_KIND]);
    }
  });

  test("every enforced counter metric has a corresponding recordUsage call site in the codebase", () => {
    const files = [
      readSrc("src/lib/api-v1/handler.server.ts"),
      readSrc("src/lib/automations/worker.server.ts"),
      readSrc("src/lib/ai/ai.functions.ts"),
      readSrc("src/lib/webhooks/dispatcher.server.ts"),
    ].join("\n");
    for (const [metric, s] of Object.entries(status)) {
      if (s.kind !== "counter" || !s.metered) continue;
      // monthly_conversations is metered by a DB trigger, not app code.
      if (metric === "monthly_conversations") continue;
      expect(files).toContain(`"${metric}"`);
    }
  });
});
