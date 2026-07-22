// Escape user-supplied text before interpolating it into a PostgREST
// `.or()` / `.filter()` value. PostgREST treats commas, parentheses, and
// quotes as control characters that split OR clauses; SQL LIKE treats %,
// _, and \ as wildcards. Wrapping the value in double quotes lets
// PostgREST take it literally, and doubling embedded quotes/backslashes
// keeps the wrapping intact.
export function escapePostgrestLikeValue(input: string): string {
  const likeSafe = input.replace(/\\/g, "\\\\").replace(/[%_]/g, (m) => "\\" + m);
  const quoted = likeSafe.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return `"${quoted}"`;
}
