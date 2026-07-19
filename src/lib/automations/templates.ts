// Client-safe: safe {{var}} renderer restricted to TEMPLATE_VARS. Never
// evaluates code; never traverses beyond the allowlisted paths.
import { TEMPLATE_VARS } from "./registry";

const ALLOW = new Set<string>(TEMPLATE_VARS);
const RE = /\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g;

export function renderTemplate(input: string, ctx: Record<string, any>): string {
  if (typeof input !== "string") return "";
  return input.replace(RE, (_m, key: string) => {
    if (!ALLOW.has(key)) return "";
    const parts = key.split(".");
    let cur: any = ctx;
    for (const p of parts) {
      if (cur == null || typeof cur !== "object") return "";
      cur = cur[p];
    }
    if (cur == null) return "";
    if (typeof cur === "string" || typeof cur === "number" || typeof cur === "boolean") return String(cur);
    return "";
  });
}

/** Walk a small config object and render all string leaves. Depth-limited to
 *  prevent pathological inputs. */
export function renderConfigStrings<T>(value: T, ctx: Record<string, any>, depth = 0): T {
  if (depth > 4) return value;
  if (typeof value === "string") return renderTemplate(value, ctx) as unknown as T;
  if (Array.isArray(value)) return value.map((v) => renderConfigStrings(v, ctx, depth + 1)) as unknown as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = renderConfigStrings(v, ctx, depth + 1);
    }
    return out as unknown as T;
  }
  return value;
}
