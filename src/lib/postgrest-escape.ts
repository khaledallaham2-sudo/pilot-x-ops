// Escape user-supplied text before interpolating it into a PostgREST
// `.or()` filter value. PostgREST treats commas, parentheses, and quotes
// as control characters that can split or extend the OR clause. Wrapping
// the value in double quotes forces PostgREST to take it literally;
// embedded quotes and backslashes are escaped so the wrapping stays
// intact. LIKE wildcards (%/_) are also escaped so a user searching for
// them does not accidentally match everything.
export function escapePostgrestLikeValue(input: string): string {
  const likeEscaped = input
    .replace(/\\/g, "\\\\")
    .replace(/[%_]/g, (m) => "\\" + m);
  const quoteEscaped = likeEscaped.replace(/"/g, '\\"');
  return `"${quoteEscaped}"`;
}

// Same escaping as escapePostgrestLikeValue, but wraps the escaped
// fragment in real % wildcards for a "contains" ILIKE match. Use this
// for search boxes: the wildcards added here are intentional, while
// any %/_ in the user input itself stays escaped.
export function escapePostgrestContainsValue(input: string): string {
  const escaped = escapePostgrestLikeValue(input);
  return `"%${escaped.slice(1, -1)}%"`;
}
