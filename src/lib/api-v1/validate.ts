import { z } from "zod";

export const uuidSchema = z.string().uuid({ message: "must be a UUID" });

export function reject(msg: string, details?: unknown): never {
  const e = new Error(msg) as any;
  e.status = 400;
  e.code = "invalid_request";
  e.details = details;
  throw e;
}

/**
 * Enforce that a body does NOT include any of these fields.
 * Used to fail loudly on `organization_id` / system-managed spoofing.
 */
export function rejectUnknownFields(body: Record<string, unknown>, allowed: readonly string[]): void {
  for (const k of Object.keys(body)) {
    if (!allowed.includes(k)) {
      const e = new Error(`Unsupported field: ${k}`) as any;
      e.status = 400;
      e.code = "unsupported_field";
      throw e;
    }
  }
}

/**
 * Reject any body that carries an organization-id-alike field. External
 * callers MUST NOT supply org identity — it is derived from the API key.
 */
export function rejectOrgFields(body: Record<string, unknown>): void {
  for (const k of ["organization_id", "org_id", "workspace_id"]) {
    if (k in body) {
      const e = new Error(`Field '${k}' is not accepted; organization is derived from the API key`) as any;
      e.status = 400;
      e.code = "unsupported_field";
      throw e;
    }
  }
}

export function parseOrThrow<T>(schema: z.ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input);
  if (!r.success) {
    const e = new Error("Validation failed") as any;
    e.status = 400;
    e.code = "validation_failed";
    e.details = r.error.flatten();
    throw e;
  }
  return r.data;
}
