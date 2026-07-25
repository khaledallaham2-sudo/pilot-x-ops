// Server-only. Automation execution engine. Loads active automations for an
// event, evaluates conditions, executes actions with per-org validation, and
// records runs + steps. Never accepts client-supplied SQL, code, or URLs.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  ACTION_TYPES,
  MAX_ACTIONS_PER_AUTOMATION,
  MAX_AUTOMATIONS_PER_EVENT,
  MAX_CHAIN_DEPTH,
  MAX_WEBHOOK_ACTIONS_PER_CHAIN,
  type ActionType,
} from "./registry";
import { evaluateGroup, validateConditions, type ConditionGroup } from "./conditions";
import { renderConfigStrings, renderTemplate } from "./templates";

export type QueueEvent = {
  id: string;
  organization_id: string;
  event_id: string;
  event_type: string;
  entity_type: string;
  entity_id: string | null;
  payload: any;
  origin: string;
  chain_depth: number;
};

export type ExecutionContext = Record<string, any>;

type Action = { type: ActionType; name?: string; config?: Record<string, any>; continue_on_error?: boolean };

async function hydrateContext(ev: QueueEvent): Promise<ExecutionContext> {
  const ctx: ExecutionContext = {
    event: { id: ev.event_id, type: ev.event_type },
  };
  const p = (ev.payload && typeof ev.payload === "object" ? ev.payload : {}) as any;
  const admin = supabaseAdmin;

  const convId: string | undefined = p.conversation_id ?? (ev.entity_type === "conversation" ? ev.entity_id ?? undefined : undefined);
  if (convId) {
    const { data: conv } = await admin
      .from("conversations")
      .select("id, subject, channel, priority, status, ai_mode, customer_id, organization_id")
      .eq("id", convId).maybeSingle();
    const c = conv as any;
    if (c && c.organization_id === ev.organization_id) {
      ctx.conversation = c;
      if (c.customer_id) {
        const { data: cust } = await admin
          .from("customers")
          .select("id, full_name, email, company_id, organization_id")
          .eq("id", c.customer_id).maybeSingle();
        const cu = cust as any;
        if (cu && cu.organization_id === ev.organization_id) {
          const { data: tagRows } = await admin
            .from("entity_tags")
            .select("tag_id, tags!inner(name)")
            .eq("organization_id", ev.organization_id)
            .eq("entity_type", "customer" as any)
            .eq("entity_id", cu.id);
          const tags = (tagRows ?? []).map((r: any) => r.tags?.name).filter(Boolean);
          ctx.customer = { id: cu.id, name: cu.full_name, email: cu.email, company_id: cu.company_id, tags };
        }
      }
    }
  }
  if (ev.entity_type === "customer" && ev.entity_id) {
    const { data: cust } = await admin
      .from("customers").select("id, full_name, email, company_id, organization_id")
      .eq("id", ev.entity_id).maybeSingle();
    const cu = cust as any;
    if (cu && cu.organization_id === ev.organization_id) {
      ctx.customer = { ...(ctx.customer ?? {}), id: cu.id, name: cu.full_name, email: cu.email, company_id: cu.company_id };
    }
  }
  if (ev.entity_type === "ticket" && ev.entity_id) {
    const { data: t } = await admin
      .from("tickets").select("id, title, priority, status, organization_id")
      .eq("id", ev.entity_id).maybeSingle();
    const tk = t as any;
    if (tk && tk.organization_id === ev.organization_id) ctx.ticket = tk;
  }
  if (ev.entity_type === "message" && ev.entity_id) {
    ctx.message = { id: ev.entity_id, preview: p.preview ?? "" };
  }
  if (p.reason) ctx.ai = { escalation_reason: p.reason };
  return ctx;
}

export type ExecuteOptions = { dryRun?: boolean };

export type StepResult = {
  index: number;
  type: string;
  name?: string;
  status: "succeeded" | "failed" | "skipped";
  input_summary?: unknown;
  output_summary?: unknown;
  error?: string;
};

async function ensureSameOrg(table: string, id: string, org: string): Promise<boolean> {
  if (!id) return false;
  const { data } = await supabaseAdmin.from(table as any).select("organization_id").eq("id", id).maybeSingle();
  return !!data && (data as any).organization_id === org;
}

async function executeAction(
  ev: QueueEvent,
  ctx: ExecutionContext,
  action: Action,
  automationId: string,
  chainDepth: number,
  webhookBudget: { remaining: number },
  opts: ExecuteOptions,
): Promise<StepResult> {
  const idx = -1;
  const rendered = renderConfigStrings(action.config ?? {}, ctx) as Record<string, any>;
  const base: StepResult = {
    index: idx,
    type: action.type,
    name: action.name,
    status: "succeeded",
    input_summary: sanitize(rendered),
  };
  const admin = supabaseAdmin;
  const org = ev.organization_id;

  try {
    switch (action.type) {
      case "assign_user": {
        if (!ctx.conversation?.id) return { ...base, status: "skipped", error: "no conversation in context" };
        const userId = String(rendered.user_id ?? "");
        const { data: member } = await admin.from("organization_members")
          .select("user_id").eq("organization_id", org).eq("user_id", userId).eq("status", "active").maybeSingle();
        if (!member) throw new Error("assignee not in organization");
        if (opts.dryRun) return base;
        await admin.from("conversations").update({ assigned_user_id: userId }).eq("id", ctx.conversation.id).eq("organization_id", org);
        return base;
      }
      case "assign_team": {
        if (!ctx.conversation?.id) return { ...base, status: "skipped", error: "no conversation" };
        const teamId = String(rendered.team_id ?? "");
        if (!(await ensureSameOrg("teams", teamId, org))) throw new Error("team not in organization");
        if (opts.dryRun) return base;
        await admin.from("conversations").update({ assigned_team_id: teamId }).eq("id", ctx.conversation.id).eq("organization_id", org);
        return base;
      }
      case "set_priority": {
        if (!ctx.conversation?.id) return { ...base, status: "skipped", error: "no conversation" };
        const p = String(rendered.priority ?? "");
        if (!["low","normal","high","urgent"].includes(p)) throw new Error("invalid priority");
        if (opts.dryRun) return base;
        await admin.from("conversations").update({ priority: p as any }).eq("id", ctx.conversation.id).eq("organization_id", org);
        return base;
      }
      case "set_status": {
        if (!ctx.conversation?.id) return { ...base, status: "skipped", error: "no conversation" };
        const s = String(rendered.status ?? "");
        if (!["open","pending","closed","snoozed"].includes(s)) throw new Error("invalid status");
        if (opts.dryRun) return base;
        await admin.from("conversations").update({ status: s as any }).eq("id", ctx.conversation.id).eq("organization_id", org);
        return base;
      }
      case "escalate_conversation": {
        if (!ctx.conversation?.id) return { ...base, status: "skipped", error: "no conversation" };
        if (opts.dryRun) return base;
        // Mirror the app's escalation path (widget-ai.server.ts): record an
        // ai_escalations row and pause the AI. conversations.ai_mode is the
        // conversation_mode enum ('human_only','copilot','ai_first',
        // 'fully_automated') — there is no 'escalated' value to set.
        await admin.from("ai_escalations").insert({
          organization_id: org,
          conversation_id: ctx.conversation.id,
          reason: "manual" as any,
          detail: "Escalated by automation",
        });
        await admin.from("conversations").update({ ai_paused: true, priority: "high" as any }).eq("id", ctx.conversation.id).eq("organization_id", org);
        return base;
      }
      case "set_ai_mode": {
        if (!ctx.conversation?.id) return { ...base, status: "skipped", error: "no conversation" };
        const m = String(rendered.ai_mode ?? "");
        // conversations.ai_mode is the conversation_mode enum; accept the
        // canonical values plus the legacy aliases used by older automations.
        const MODE_MAP: Record<string, string> = {
          human_only: "human_only", copilot: "copilot", ai_first: "ai_first", fully_automated: "fully_automated",
          off: "human_only", assist: "copilot", autonomous: "fully_automated",
        };
        const mode = MODE_MAP[m];
        if (!mode) throw new Error("invalid ai_mode");
        if (opts.dryRun) return base;
        await admin.from("conversations").update({ ai_mode: mode as any, ai_paused: mode === "human_only" }).eq("id", ctx.conversation.id).eq("organization_id", org);
        return base;
      }
      case "add_tag":
      case "remove_tag": {
        const tagId = String(rendered.tag_id ?? "");
        if (!(await ensureSameOrg("tags", tagId, org))) throw new Error("tag not in organization");
        const entityType = String(rendered.entity_type ?? "conversation");
        const entityId = entityType === "customer" ? ctx.customer?.id : ctx.conversation?.id;
        if (!entityId) return { ...base, status: "skipped", error: "no entity" };
        if (opts.dryRun) return base;
        if (action.type === "add_tag") {
          await admin.from("entity_tags").upsert({ organization_id: org, tag_id: tagId, entity_type: entityType as any, entity_id: entityId }, { onConflict: "organization_id,tag_id,entity_type,entity_id" });
        } else {
          await admin.from("entity_tags").delete().eq("organization_id", org).eq("tag_id", tagId).eq("entity_type", entityType as any).eq("entity_id", entityId);
        }
        return base;
      }
      case "create_ticket": {
        const title = renderTemplate(String(rendered.title ?? "Automation-created ticket"), ctx);
        const priority = ["low","normal","high","urgent"].includes(String(rendered.priority)) ? String(rendered.priority) : "normal";
        if (opts.dryRun) return { ...base, output_summary: { title, priority } };
        const { data, error } = await admin.from("tickets").insert({
          organization_id: org,
          title,
          priority: priority as any,
          status: "open" as any,
          customer_id: ctx.customer?.id ?? null,
          company_id: ctx.customer?.company_id ?? null,
          conversation_id: ctx.conversation?.id ?? null,
        } as any).select("id").maybeSingle();
        if (error) throw error;
        return { ...base, output_summary: { ticket_id: data?.id } };
      }
      case "create_task": {
        const title = renderTemplate(String(rendered.title ?? "Automation task"), ctx);
        const assignee = rendered.assigned_user_id ? String(rendered.assigned_user_id) : null;
        if (assignee) {
          const { data } = await admin.from("organization_members").select("user_id").eq("organization_id", org).eq("user_id", assignee).eq("status","active").maybeSingle();
          if (!data) throw new Error("assignee not in organization");
        }
        if (opts.dryRun) return { ...base, output_summary: { title, assignee } };
        const { data, error } = await admin.from("tasks").insert({
          organization_id: org, title,
          description: renderTemplate(String(rendered.description ?? ""), ctx),
          assigned_user_id: assignee,
          status: "todo" as any,
        } as any).select("id").maybeSingle();
        if (error) throw error;
        return { ...base, output_summary: { task_id: data?.id } };
      }
      case "create_notification": {
        const userId = String(rendered.user_id ?? "");
        const { data: member } = await admin.from("organization_members").select("user_id").eq("organization_id", org).eq("user_id", userId).eq("status","active").maybeSingle();
        if (!member) throw new Error("recipient not in organization");
        const title = renderTemplate(String(rendered.title ?? "Automation notification"), ctx);
        if (opts.dryRun) return { ...base, output_summary: { title, userId } };
        await admin.from("notifications").insert({ organization_id: org, user_id: userId, title, body: renderTemplate(String(rendered.body ?? ""), ctx) } as any);
        return base;
      }
      case "add_internal_note": {
        if (!ctx.conversation?.id) return { ...base, status: "skipped", error: "no conversation" };
        const body = renderTemplate(String(rendered.body ?? ""), ctx);
        if (!body.trim()) throw new Error("empty note");
        if (opts.dryRun) return { ...base, output_summary: { body } };
        await admin.from("messages").insert({
          organization_id: org, conversation_id: ctx.conversation.id,
          kind: "system" as any, body, is_internal: true,
          metadata: { source: "automation", automation_id: automationId },
        } as any);
        return base;
      }
      case "send_webhook":
      case "run_n8n_workflow": {
        if (webhookBudget.remaining <= 0) throw new Error("webhook budget exceeded for chain");
        const endpointId = String(rendered.webhook_endpoint_id ?? "");
        const { data: ep } = await admin.from("webhook_endpoints").select("id, organization_id, status").eq("id", endpointId).maybeSingle();
        if (!ep || ep.organization_id !== org) throw new Error("webhook endpoint not in organization");
        if (ep.status !== "active") throw new Error("webhook endpoint not active");
        webhookBudget.remaining -= 1;
        if (opts.dryRun) return { ...base, output_summary: { endpoint_id: endpointId, would_dispatch: true } };
        // Schedule delivery through the existing secure webhook platform.
        await admin.from("webhook_deliveries").insert({
          organization_id: org,
          endpoint_id: endpointId,
          event_type: action.type === "run_n8n_workflow" ? "automation.n8n_workflow" : "automation.custom",
          payload: {
            entity_type: ev.entity_type, entity_id: ev.entity_id,
            data: { automation_id: automationId, source_event_id: ev.event_id, event_type: ev.event_type, mapped: rendered.payload ?? null },
          } as any,
          dedupe_key: `${automationId}:${ev.event_id}:${action.type}`,
          status: "pending" as any,
          next_attempt_at: new Date().toISOString(),
        } as any);
        return { ...base, output_summary: { endpoint_id: endpointId, scheduled: true } };
      }
      default:
        throw new Error(`unknown action type '${(action as any).type}'`);
    }
  } catch (e) {
    return { ...base, status: "failed", error: e instanceof Error ? e.message : "action failed" };
  }
}

function sanitize(v: unknown): unknown {
  // Strip anything that looks like a secret. Coarse allowlist of common
  // sensitive keys — action inputs never legitimately include these.
  if (!v || typeof v !== "object") return v;
  const bad = /(secret|token|password|api[-_]?key|authorization)/i;
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    out[k] = bad.test(k) ? "[redacted]" : val;
  }
  return out;
}

export async function loadMatchingAutomations(org: string, eventType: string) {
  const admin = supabaseAdmin;
  const { data } = await admin.from("automations")
    .select("id, name, conditions, actions, trigger_type, trigger_config, status, organization_id, run_count")
    .eq("organization_id", org).eq("status", "active").eq("trigger_type", eventType)
    .limit(MAX_AUTOMATIONS_PER_EVENT);
  return data ?? [];
}

export function validateAutomationForActivation(a: {
  trigger_type: string | null; conditions: unknown; actions: unknown;
}): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!a.trigger_type) errors.push("trigger_type is required");
  const acts = Array.isArray(a.actions) ? (a.actions as Action[]) : [];
  if (acts.length === 0) errors.push("at least one action is required");
  if (acts.length > MAX_ACTIONS_PER_AUTOMATION) errors.push(`too many actions (max ${MAX_ACTIONS_PER_AUTOMATION})`);
  for (const [i, act] of acts.entries()) {
    if (!ACTION_TYPES.includes(act?.type as ActionType)) errors.push(`actions[${i}].type invalid`);
  }
  const cErrs = validateConditions(a.conditions);
  for (const e of cErrs) errors.push(`${e.path}: ${e.message}`);
  return { valid: errors.length === 0, errors };
}

export async function executeAutomation(
  ev: QueueEvent,
  automation: { id: string; conditions: ConditionGroup | any; actions: Action[] | any },
  opts: ExecuteOptions,
  webhookBudget: { remaining: number },
): Promise<{ status: "succeeded" | "partially_failed" | "failed" | "skipped"; steps: StepResult[]; skipped_reason?: string }> {
  if (ev.chain_depth >= MAX_CHAIN_DEPTH) {
    return { status: "skipped", steps: [], skipped_reason: "maximum_chain_depth_exceeded" };
  }
  const ctx = await hydrateContext(ev);
  const group: ConditionGroup = (automation.conditions && typeof automation.conditions === "object")
    ? automation.conditions : { match: "all", rules: [] };
  if (!evaluateGroup(ctx, group)) {
    return { status: "skipped", steps: [], skipped_reason: "conditions_not_met" };
  }
  const acts: Action[] = Array.isArray(automation.actions) ? automation.actions : [];
  const results: StepResult[] = [];
  let anyFailed = false;
  for (const [i, action] of acts.entries()) {
    if (i >= MAX_ACTIONS_PER_AUTOMATION) break;
    const r = await executeAction(ev, ctx, action, automation.id, ev.chain_depth, webhookBudget, opts);
    r.index = i;
    results.push(r);
    if (r.status === "failed" && !action.continue_on_error) {
      anyFailed = true;
      break;
    }
    if (r.status === "failed") anyFailed = true;
  }
  const anySuccess = results.some((r) => r.status === "succeeded");
  let status: "succeeded" | "partially_failed" | "failed" = "succeeded";
  if (anyFailed && anySuccess) status = "partially_failed";
  else if (anyFailed) status = "failed";
  return { status, steps: results };
}
