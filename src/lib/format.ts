export function relativeTime(input: string | Date | null | undefined): string {
  if (!input) return "";
  const d = typeof input === "string" ? new Date(input) : input;
  const diff = (Date.now() - d.getTime()) / 1000;
  const future = diff < 0;
  const secs = Math.abs(diff);
  if (secs < 60) return future ? "in <1m" : "just now";
  if (secs < 3600) return future ? `in ${Math.floor(secs / 60)}m` : `${Math.floor(secs / 60)}m ago`;
  if (secs < 86400) return future ? `in ${Math.floor(secs / 3600)}h` : `${Math.floor(secs / 3600)}h ago`;
  if (secs < 86400 * 7) return future ? `in ${Math.floor(secs / 86400)}d` : `${Math.floor(secs / 86400)}d ago`;
  return d.toLocaleDateString();
}

export function initialsOf(name: string | null | undefined, fallback = "??"): string {
  if (!name) return fallback;
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function humanError(e: unknown): string {
  if (!e) return "Something went wrong";
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return "Something went wrong";
}
