// Client-safe: pure condition evaluator. No I/O.
import { CONDITION_FIELDS, OPERATORS_FOR_TYPE, MAX_CONDITIONS_PER_AUTOMATION, type ConditionField } from "./registry";

export type ConditionRule = {
  field: string;
  operator: string;
  value?: unknown;
};
export type ConditionGroup = {
  match: "all" | "any";
  rules: ConditionRule[];
};

export type ValidationError = { path: string; message: string };

export function validateConditions(cond: unknown): ValidationError[] {
  const errs: ValidationError[] = [];
  if (!cond || typeof cond !== "object") {
    return [{ path: "conditions", message: "must be an object" }];
  }
  const g = cond as ConditionGroup;
  if (g.match !== "all" && g.match !== "any") {
    errs.push({ path: "conditions.match", message: "must be 'all' or 'any'" });
  }
  if (!Array.isArray(g.rules)) {
    return [{ path: "conditions.rules", message: "must be an array" }];
  }
  if (g.rules.length > MAX_CONDITIONS_PER_AUTOMATION) {
    errs.push({ path: "conditions.rules", message: `too many rules (max ${MAX_CONDITIONS_PER_AUTOMATION})` });
  }
  g.rules.forEach((r, i) => {
    const type = (CONDITION_FIELDS as Record<string, string>)[r.field];
    if (!type) {
      errs.push({ path: `conditions.rules[${i}].field`, message: `unknown field '${r.field}'` });
      return;
    }
    const ops = OPERATORS_FOR_TYPE[type] ?? [];
    if (!ops.includes(r.operator)) {
      errs.push({ path: `conditions.rules[${i}].operator`, message: `operator '${r.operator}' not allowed for ${type}` });
    }
  });
  return errs;
}

/** Resolve dotted field path against a plain context object. Only fields
 *  listed in CONDITION_FIELDS are queried; anything else returns undefined. */
export function resolveField(context: Record<string, any>, field: string): unknown {
  if (!(field in CONDITION_FIELDS)) return undefined;
  const parts = field.split(".");
  let cur: any = context;
  for (const p of parts) {
    if (cur == null || typeof cur !== "object") return undefined;
    cur = cur[p];
  }
  return cur;
}

export function evaluateRule(context: Record<string, any>, rule: ConditionRule): boolean {
  const lhs = resolveField(context, rule.field);
  const v = rule.value;
  switch (rule.operator) {
    case "exists": return lhs !== undefined && lhs !== null && lhs !== "";
    case "not_exists": return lhs === undefined || lhs === null || lhs === "";
    case "equals": return lhs === v;
    case "not_equals": return lhs !== v;
    case "contains":
      if (Array.isArray(lhs)) return lhs.includes(v as never);
      return typeof lhs === "string" && typeof v === "string" && lhs.toLowerCase().includes(v.toLowerCase());
    case "not_contains":
      if (Array.isArray(lhs)) return !lhs.includes(v as never);
      return !(typeof lhs === "string" && typeof v === "string" && lhs.toLowerCase().includes(v.toLowerCase()));
    case "in": return Array.isArray(v) && (v as unknown[]).includes(lhs);
    case "not_in": return Array.isArray(v) && !(v as unknown[]).includes(lhs);
    case "starts_with": return typeof lhs === "string" && typeof v === "string" && lhs.toLowerCase().startsWith(v.toLowerCase());
    case "ends_with": return typeof lhs === "string" && typeof v === "string" && lhs.toLowerCase().endsWith(v.toLowerCase());
    case "greater_than": return typeof lhs === "number" && typeof v === "number" && lhs > v;
    case "less_than": return typeof lhs === "number" && typeof v === "number" && lhs < v;
    default: return false;
  }
}

export function evaluateGroup(context: Record<string, any>, group: ConditionGroup): boolean {
  if (!group || !Array.isArray(group.rules) || group.rules.length === 0) return true;
  if (group.match === "any") return group.rules.some((r) => evaluateRule(context, r));
  return group.rules.every((r) => evaluateRule(context, r));
}
