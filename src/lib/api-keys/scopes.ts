// Client-safe: API key scope catalog. Imported by UI and server code.
// Coarse-grained, resource:action pairs. Read is a subset of write.

export const API_SCOPES = [
  { id: "conversations:read", group: "Conversations", desc: "List conversations and messages" },
  { id: "conversations:write", group: "Conversations", desc: "Create, update, assign, close conversations" },
  { id: "messages:read", group: "Conversations", desc: "Read messages inside a conversation" },
  { id: "messages:write", group: "Conversations", desc: "Send messages, notes, and replies" },
  { id: "customers:read", group: "CRM", desc: "List and view customers" },
  { id: "customers:write", group: "CRM", desc: "Create and update customers" },
  { id: "companies:read", group: "CRM", desc: "List and view companies" },
  { id: "companies:write", group: "CRM", desc: "Create and update companies" },
  { id: "tickets:read", group: "Tickets", desc: "List and view tickets" },
  { id: "tickets:write", group: "Tickets", desc: "Create and update tickets" },
  { id: "tasks:read", group: "Tasks", desc: "List and view tasks" },
  { id: "tasks:write", group: "Tasks", desc: "Create and update tasks" },
  { id: "tags:read", group: "Tags", desc: "List tags" },
  { id: "tags:write", group: "Tags", desc: "Attach and detach tags" },
  { id: "knowledge:read", group: "Knowledge", desc: "Read knowledge sources and articles" },
  { id: "knowledge:write", group: "Knowledge", desc: "Create and update knowledge articles" },
  { id: "agents:read", group: "AI Agents", desc: "Read AI agent configuration and metrics" },
  { id: "agents:write", group: "AI Agents", desc: "Update and toggle AI agents" },
  { id: "ai:invoke", group: "AI Agents", desc: "Invoke AI agents to generate replies (billable)" },
  { id: "webhooks:read", group: "Webhooks", desc: "List webhook endpoints and deliveries" },
] as const;

export type ApiScope = (typeof API_SCOPES)[number]["id"];
export const ALL_SCOPE_IDS = API_SCOPES.map((s) => s.id) as readonly ApiScope[];

/**
 * Scopes classified as "sensitive infrastructure": creation is restricted
 * to owner / admin dashboard roles. Managers can create operational keys
 * (read + normal write) but not toggle AI agents, mutate the knowledge base
 * (which grounds every AI reply), or read webhook delivery streams.
 *
 * Rationale:
 *   - agents:write  — can activate/pause AI agents (material inference cost)
 *   - knowledge:write — mutating the KB reshapes every downstream AI answer
 *   - webhooks:read — delivery payloads may echo message previews
 *
 * If billing / organization / member-management scopes are added later, add
 * them here as well.
 */
export const RESTRICTED_SCOPES: readonly ApiScope[] = [
  "agents:write",
  "knowledge:write",
  "webhooks:read",
];

export function isRestrictedScope(s: string): boolean {
  return (RESTRICTED_SCOPES as readonly string[]).includes(s);
}

export function isValidScope(s: string): s is ApiScope {
  return (ALL_SCOPE_IDS as readonly string[]).includes(s);
}

export function normalizeScopes(input: unknown): ApiScope[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  for (const raw of input) {
    if (typeof raw !== "string") continue;
    const v = raw.trim();
    if (isValidScope(v)) seen.add(v);
  }
  return Array.from(seen) as ApiScope[];
}
