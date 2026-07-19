// Server-only. Automation worker: claim queued events, execute matching
// automations, persist runs + steps. Idempotent per (automation, event).
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  executeAutomation, loadMatchingAutomations, type QueueEvent,
} from "./engine.server";
import { MAX_WEBHOOK_ACTIONS_PER_CHAIN } from "./registry";
import { assertUsageLimit, recordUsage } from "@/lib/billing/usage.server";
import { BillingError } from "@/lib/billing/entitlements.server";

export async function processAutomationBatch(limit = 25): Promise<{
  claimed: number; runs_created: number; runs_skipped: number; runs_failed: number;
}> {
  const admin = supabaseAdmin;
  const { data: rows, error } = await admin.rpc("automation_event_claim", { _limit: limit });
  if (error) throw error;
  const events = (rows ?? []) as QueueEvent[];

  let runsCreated = 0; let runsSkipped = 0; let runsFailed = 0;

  for (const ev of events) {
    try {
      const automations = await loadMatchingAutomations(ev.organization_id, ev.event_type);
      const webhookBudget = { remaining: MAX_WEBHOOK_ACTIONS_PER_CHAIN };

      for (const auto of automations) {
        // Billing enforcement (Stage G). Refuse to schedule a new run once
        // the org has exhausted its automation_runs quota for the period.
        // Idempotency below still absorbs duplicates on retry.
        try {
          await assertUsageLimit(ev.organization_id, "automation_runs", 1);
        } catch (err) {
          if (err instanceof BillingError) {
            runsSkipped++;
            continue; // silently skip; the event stays processed after the loop
          }
          throw err;
        }

        // Idempotency: unique (automation_id, source_event_id).
        const { data: inserted, error: insErr } = await admin
          .from("automation_runs")
          .insert({
            organization_id: ev.organization_id,
            automation_id: auto.id,
            source_event_id: ev.event_id,
            trigger_type: ev.event_type,
            status: "running" as any,
            chain_depth: ev.chain_depth,
            started_at: new Date().toISOString(),
          })
          .select("id")
          .maybeSingle();
        if (insErr) {
          if (/duplicate key/i.test(insErr.message)) continue; // already ran
          throw insErr;
        }
        const runId = inserted!.id as string;

        // Meter usage. Idempotency key = run id, so worker crash + reclaim
        // of the same run (which produces the same runId once inserted)
        // cannot double-charge.
        await recordUsage({
          orgId: ev.organization_id, metric: "automation_runs", quantity: 1,
          sourceType: "automation_run", sourceId: runId,
          idempotencyKey: `arun:${runId}`,
          metadata: { automation_id: auto.id, event_type: ev.event_type },
        }).catch((e) => console.error("[billing.usage] automation metering failed", e.message));

        // Set chain depth in a session variable so trigger-based emitters can
        // forward it (prevents unbounded automation loops via cascading writes).
        // Cleared in the finally block below. Best-effort: wrapped in try/catch
        // since the set_config RPC may not exist on all deployments.
        try {
          await (admin.rpc as any)("set_config", {
            setting_name: "app.automation_chain_depth",
            setting_value: String(ev.chain_depth + 1),
            is_local: true,
          });
        } catch { /* best-effort */ }

        let outcome;
        try {
          outcome = await executeAutomation(ev, auto as any, { dryRun: false }, webhookBudget);
        } finally {
          try {
            await (admin.rpc as any)("set_config", {
              setting_name: "app.automation_chain_depth",
              setting_value: "0",
              is_local: true,
            });
          } catch { /* best-effort cleanup */ }
        }
        if (outcome.steps.length) {
          await admin.from("automation_run_steps").insert(outcome.steps.map((s) => ({
            organization_id: ev.organization_id,
            automation_run_id: runId,
            step_index: s.index,
            step_type: s.type,
            step_name: s.name,
            status: s.status,
            input_summary: s.input_summary as any,
            output_summary: s.output_summary as any,
            error_summary: s.error?.slice(0, 500),
            started_at: new Date().toISOString(),
            completed_at: new Date().toISOString(),
          })));
        }
        await admin.from("automation_runs").update({
          status: outcome.status as any,
          completed_at: new Date().toISOString(),
          error_summary: outcome.steps.find((s) => s.status === "failed")?.error?.slice(0, 500) ?? null,
          skipped_reason: outcome.skipped_reason ?? null,
        }).eq("id", runId);
        await admin.from("automations").update({
          last_run_at: new Date().toISOString(),
          run_count: ((auto as any).run_count ?? 0) + 1,
        }).eq("id", auto.id);

        if (outcome.status === "skipped") runsSkipped++;
        else if (outcome.status === "failed") runsFailed++;
        else runsCreated++;
      }

      await admin.from("automation_event_queue").update({
        status: "processed", processed_at: new Date().toISOString(), claim_expires_at: null,
      }).eq("id", ev.id);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "automation worker error";
      await admin.from("automation_event_queue").update({
        status: "failed", last_error: msg.slice(0, 500),
        next_attempt_at: new Date(Date.now() + 60_000).toISOString(),
        claim_expires_at: null,
      }).eq("id", ev.id);
    }
  }

  return { claimed: events.length, runs_created: runsCreated, runs_skipped: runsSkipped, runs_failed: runsFailed };
}
