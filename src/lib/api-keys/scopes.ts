// Client-safe: API key scope catalog. Imported by UI and server code.
// Coarse-grained, resource:action pairs. Read is a subset of write.

export const API_SCOPES = [
  { id: "conversations:read", group: "Conversations", desc: "List conversations and messages" },
  { id: "conversations:write", group: "Conversations", desc: "Create, update, assign, close conversations" },
  { id: "messages:write", group: "Conversations", desc: "Send messages as an agent" },
  { id: "customers:read", group: "CRM", desc: "List and view customers" },
  { id: "customers:write", group: "CRM", desc: "Create and update customers" },
  { id: "companies:read", group: "CRM", desc: "List and view companies" },
  { id: "companies:write", group: "CRM", desc: "Create and update companies" },
  { id: "tickets:read", group: "Tickets", desc: "List and view tickets" },
  { id: "tickets:write", group: "Tickets", desc: "Create and update tickets" },
  { id: "knowledge:read", group: "Knowledge", desc: "Read knowledge sources and articles" },
  { id: "knowledge:write", group: "Knowledge", desc: "Create and update knowledge articles" },
  { id: "agents:read", group: "AI Agents", desc: "Read AI agent configuration and metrics" },
  { id: "agents:write", group: "AI Agents", desc: "Update and toggle AI agents" },
  { id: "webhooks:read", group: "Webhooks", desc: "List webhook endpoints and deliveries" },
] as const;

export type ApiScope = (typeof API_SCOPES)[number]["id"];
export const ALL_SCOPE_IDS = API_SCOPES.map((s) => s.id) as readonly ApiScope[];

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
