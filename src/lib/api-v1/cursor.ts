// Cursor pagination helpers. Cursors are opaque base64url of `{t,i}` where
// t = created_at ISO and i = row id. External callers must treat them as
// opaque — we do not promise stability of internal fields.

export interface Cursor {
  t: string; // created_at ISO
  i: string; // id
}

export function encodeCursor(c: Cursor): string {
  const json = JSON.stringify(c);
  return Buffer.from(json, "utf8").toString("base64url");
}

export function decodeCursor(raw: string | null | undefined): Cursor | null {
  if (!raw) return null;
  try {
    const s = Buffer.from(raw, "base64url").toString("utf8");
    const j = JSON.parse(s);
    if (
      typeof j?.t === "string" &&
      typeof j?.i === "string" &&
      /^\d{4}-\d{2}-\d{2}T/.test(j.t) &&
      /^[0-9a-f-]{36}$/i.test(j.i)
    ) return { t: j.t, i: j.i };
    return null;
  } catch { return null; }
}

export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 100;

export function clampLimit(raw: unknown): number {
  const n = typeof raw === "string" ? Number.parseInt(raw, 10) : (raw as number | undefined);
  if (!Number.isFinite(n) || (n as number) < 1) return DEFAULT_LIMIT;
  return Math.min(MAX_LIMIT, n as number);
}
