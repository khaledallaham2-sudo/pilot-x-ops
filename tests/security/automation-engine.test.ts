import { describe, it, expect } from "vitest";
import { evaluateGroup, evaluateRule, validateConditions } from "@/lib/automations/conditions";
import { renderTemplate, renderConfigStrings } from "@/lib/automations/templates";
import {
  TRIGGER_TYPES, CONDITION_FIELDS, OPERATORS_FOR_TYPE, ACTION_TYPES,
  MAX_ACTIONS_PER_AUTOMATION, MAX_CHAIN_DEPTH,
} from "@/lib/automations/registry";

describe("automation-engine: registry allowlists", () => {
  it("triggers are a fixed set", () => {
    expect(TRIGGER_TYPES).toContain("conversation.created");
    expect(TRIGGER_TYPES).toContain("ai.escalated");
    expect(TRIGGER_TYPES).not.toContain("arbitrary.event");
  });
  it("condition fields are typed", () => {
    expect(CONDITION_FIELDS["customer.tags"]).toBe("string[]");
    expect((CONDITION_FIELDS as any)["window.__proto__"]).toBeUndefined();
  });
  it("actions are a fixed set", () => {
    expect(ACTION_TYPES).toContain("send_webhook");
    expect(ACTION_TYPES).toContain("run_n8n_workflow");
    expect(ACTION_TYPES).not.toContain("run_arbitrary_js");
  });
});

describe("automation-engine: conditions validation", () => {
  it("rejects unknown fields", () => {
    const e = validateConditions({ match: "all", rules: [{ field: "customer.password", operator: "equals", value: "x" }] });
    expect(e.some((x) => /unknown field/.test(x.message))).toBe(true);
  });
  it("rejects invalid operator for field type", () => {
    const e = validateConditions({ match: "all", rules: [{ field: "ai.confidence", operator: "contains", value: "x" }] });
    expect(e.some((x) => /not allowed/.test(x.message))).toBe(true);
  });
  it("accepts valid ALL and ANY groups", () => {
    expect(validateConditions({ match: "all", rules: [{ field: "conversation.channel", operator: "equals", value: "live_chat" }] })).toEqual([]);
    expect(validateConditions({ match: "any", rules: [{ field: "customer.tags", operator: "contains", value: "vip" }] })).toEqual([]);
  });
  it("caps rule count", () => {
    const rules = Array.from({ length: 50 }, () => ({ field: "event.type", operator: "equals", value: "x" }));
    const e = validateConditions({ match: "all", rules });
    expect(e.some((x) => /too many/.test(x.message))).toBe(true);
  });
});

describe("automation-engine: condition evaluation", () => {
  const ctx = {
    event: { type: "conversation.created" },
    customer: { tags: ["vip", "beta"], email: "a@b.co" },
    conversation: { channel: "live_chat", priority: "normal" },
    ai: { confidence: 0.42 },
  };
  it("evaluates ALL group", () => {
    expect(evaluateGroup(ctx, { match: "all", rules: [
      { field: "conversation.channel", operator: "equals", value: "live_chat" },
      { field: "customer.tags", operator: "contains", value: "vip" },
    ]})).toBe(true);
  });
  it("evaluates ANY group", () => {
    expect(evaluateGroup(ctx, { match: "any", rules: [
      { field: "conversation.channel", operator: "equals", value: "email" },
      { field: "customer.tags", operator: "contains", value: "vip" },
    ]})).toBe(true);
  });
  it("returns false when ALL not satisfied", () => {
    expect(evaluateGroup(ctx, { match: "all", rules: [
      { field: "conversation.channel", operator: "equals", value: "email" },
    ]})).toBe(false);
  });
  it("empty rule set is truthy (no filter)", () => {
    expect(evaluateGroup(ctx, { match: "all", rules: [] })).toBe(true);
  });
  it("numeric comparisons only accept numbers", () => {
    expect(evaluateRule(ctx, { field: "ai.confidence", operator: "less_than", value: 0.5 })).toBe(true);
    expect(evaluateRule(ctx, { field: "ai.confidence", operator: "less_than", value: "0.9" as any })).toBe(false);
  });
  it("unknown field never resolves", () => {
    expect(evaluateRule(ctx, { field: "customer.secret", operator: "exists" })).toBe(false);
  });
});

describe("automation-engine: safe template rendering", () => {
  const ctx = { customer: { name: "Alice", email: "a@b.co", secret: "shhh" }, event: { type: "x", id: "e1" } };
  it("only renders allowlisted variables", () => {
    expect(renderTemplate("Hi {{customer.name}} — {{customer.secret}}", ctx)).toBe("Hi Alice — ");
  });
  it("does not evaluate code", () => {
    expect(renderTemplate("{{ 1+1 }}", ctx)).not.toBe("2");
    expect(renderTemplate("{{customer.__proto__}}", ctx)).toBe("");
  });
  it("walks config objects safely", () => {
    const out = renderConfigStrings({ title: "For {{customer.name}}", nested: { body: "hi {{customer.email}}" } }, ctx);
    expect(out).toEqual({ title: "For Alice", nested: { body: "hi a@b.co" } });
  });
});

describe("automation-engine: limits", () => {
  it("caps sane maxima", () => {
    expect(MAX_ACTIONS_PER_AUTOMATION).toBeLessThanOrEqual(20);
    expect(MAX_CHAIN_DEPTH).toBeLessThanOrEqual(10);
  });
  it("operator allowlist per type", () => {
    expect(OPERATORS_FOR_TYPE.string).toContain("equals");
    expect(OPERATORS_FOR_TYPE.number).not.toContain("contains");
  });
});
