// Server function for saving/activating automations with validation, and
// for triggering a dry-run against a sample or existing event. Uses the
// authenticated Supabase middleware so RLS + can_manage_ai enforce role.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { validateAutomationForActivation } from "./engine.server";

const ActionSchema = z.object({
  type: z.string(),
  name: z.string().optional(),
  config: z.record(z.any()).optional(),
  continue_on_error: z.boolean().optional(),
});
const RuleSchema = z.object({ field: z.string(), operator: z.string(), value: z.any().optional() });
const ConditionsSchema = z.object({ match: z.enum(["all","any"]), rules: z.array(RuleSchema).max(20) });

const SaveSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(120),
  description: z.string().max(500).optional().nullable(),
  trigger_type: z.string(),
  trigger_config: z.record(z.any()).default({}),
  conditions: ConditionsSchema,
  actions: z.array(ActionSchema).max(15),
  activate: z.boolean().optional(),
});

export const saveAutomation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => SaveSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    // Ensure the automation belongs to an org the caller can manage.
    const { data: existing, error: readErr } = await supabase
      .from("automations").select("id, organization_id").eq("id", data.id).maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (!existing) throw new Error("not found");

    if (data.activate) {
      const v = validateAutomationForActivation({
        trigger_type: data.trigger_type,
        conditions: data.conditions,
        actions: data.actions,
      });
      if (!v.valid) throw new Error(`invalid_for_activation: ${v.errors.join("; ")}`);
    }

    const { error: upErr } = await supabase.from("automations").update({
      name: data.name,
      description: data.description ?? null,
      trigger_type: data.trigger_type,
      trigger_config: data.trigger_config as any,
      conditions: data.conditions as any,
      actions: data.actions as any,
      status: (data.activate ? "active" : "draft") as any,
    }).eq("id", data.id);
    if (upErr) throw new Error(upErr.message);

    await supabase.from("audit_logs").insert({
      organization_id: (existing as any).organization_id,
      actor_user_id: userId,
      action: data.activate ? "automation.activated" : "automation.updated",
      entity_type: "automation",
      entity_id: data.id,
    } as any);
    return { ok: true };
  });

const DryRunSchema = z.object({
  automation_id: z.string().uuid(),
  sample_event: z.object({
    event_type: z.string(),
    entity_type: z.string(),
    entity_id: z.string().uuid().nullable().optional(),
    payload: z.record(z.any()).default({}),
  }),
});

export const dryRunAutomation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => DryRunSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { data: a, error } = await supabase.from("automations")
      .select("id, organization_id, conditions, actions, trigger_type")
      .eq("id", data.automation_id).maybeSingle();
    if (error || !a) throw new Error("not found");
    const auto = a as any;

    // Load engine dynamically (server-only import).
    const { executeAutomation } = await import("@/lib/automations/engine.server");
    const { MAX_WEBHOOK_ACTIONS_PER_CHAIN } = await import("@/lib/automations/registry");
    const budget = { remaining: MAX_WEBHOOK_ACTIONS_PER_CHAIN };
    const fakeEvent = {
      id: "dry-run",
      organization_id: auto.organization_id,
      event_id: "00000000-0000-0000-0000-000000000000",
      event_type: data.sample_event.event_type,
      entity_type: data.sample_event.entity_type,
      entity_id: data.sample_event.entity_id ?? null,
      payload: data.sample_event.payload,
      origin: "dry_run",
      chain_depth: 0,
    };
    const result = await executeAutomation(fakeEvent as any, auto, { dryRun: true }, budget);
    return JSON.parse(JSON.stringify({ status: result.status, steps: result.steps, skipped_reason: result.skipped_reason })) as any;
  });
