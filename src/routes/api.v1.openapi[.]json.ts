import { createFileRoute } from "@tanstack/react-router";
import { API_SCOPES } from "@/lib/api-keys/scopes";

// Static OpenAPI 3.1 skeleton. Kept intentionally hand-written and terse —
// deep schemas can be added later without changing the routing surface.
function buildSpec() {
  const scopeIds = API_SCOPES.map((s) => s.id);
  return {
    openapi: "3.1.0",
    info: {
      title: "OpsPilot External API",
      version: "1.0.0",
      description:
        "OpsPilot's versioned REST API. All requests require an API key issued in the OpsPilot dashboard (Settings → API Keys). Send it as `Authorization: Bearer <key>` or `X-API-Key: <key>`.",
    },
    servers: [{ url: "/api/v1", description: "OpsPilot v1" }],
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "opk_<env>_<prefix>.<secret>" },
        apiKeyHeader: { type: "apiKey", in: "header", name: "X-API-Key" },
      },
      schemas: {
        Error: {
          type: "object",
          required: ["error"],
          properties: {
            error: {
              type: "object",
              required: ["code", "message"],
              properties: {
                code: { type: "string", enum: ["unauthorized", "forbidden", "not_found", "invalid_request", "unsupported_field", "validation_failed", "conflict", "rate_limited", "payload_too_large", "internal_error"] },
                message: { type: "string" },
                details: {},
              },
            },
          },
        },
        Pagination: {
          type: "object",
          properties: {
            limit: { type: "integer" },
            has_more: { type: "boolean" },
            next_cursor: { type: ["string", "null"] },
          },
        },
      },
    },
    security: [{ bearerAuth: [] }, { apiKeyHeader: [] }],
    tags: [
      { name: "Customers" }, { name: "Companies" }, { name: "Conversations" },
      { name: "Messages" }, { name: "Tickets" }, { name: "Tasks" }, { name: "AI" },
    ],
    "x-opspilot-scopes": scopeIds,
    "x-opspilot-rate-limits": {
      window_seconds: 60,
      buckets: { read: 300, write: 120, ai: 20 },
    },
    "x-opspilot-idempotency": {
      header: "Idempotency-Key",
      ttl_seconds: 86400,
      supported_endpoints: [
        "POST /customers", "POST /companies", "POST /conversations",
        "POST /conversations/:id/messages", "POST /conversations/:id/notes",
        "POST /tickets", "POST /tasks", "POST /ai/agents/:id/invoke",
      ],
    },
    paths: {
      "/customers": { get: { tags: ["Customers"], security: [{ bearerAuth: [] }], "x-opspilot-scope": "customers:read" }, post: { tags: ["Customers"], "x-opspilot-scope": "customers:write" } },
      "/customers/{id}": { get: { tags: ["Customers"], "x-opspilot-scope": "customers:read" }, patch: { tags: ["Customers"], "x-opspilot-scope": "customers:write" } },
      "/companies": { get: { tags: ["Companies"], "x-opspilot-scope": "companies:read" }, post: { tags: ["Companies"], "x-opspilot-scope": "companies:write" } },
      "/companies/{id}": { get: { tags: ["Companies"], "x-opspilot-scope": "companies:read" }, patch: { tags: ["Companies"], "x-opspilot-scope": "companies:write" } },
      "/conversations": { get: { tags: ["Conversations"], "x-opspilot-scope": "conversations:read" }, post: { tags: ["Conversations"], "x-opspilot-scope": "conversations:write" } },
      "/conversations/{id}": { get: { tags: ["Conversations"], "x-opspilot-scope": "conversations:read" } },
      "/conversations/{id}/messages": {
        get: { tags: ["Messages"], "x-opspilot-scope": "messages:read" },
        post: { tags: ["Messages"], "x-opspilot-scope": "messages:write" },
      },
      "/conversations/{id}/notes": { post: { tags: ["Messages"], "x-opspilot-scope": "messages:write" } },
      "/conversations/{id}/tags": { post: { tags: ["Conversations"], "x-opspilot-scope": "tags:write" } },
      "/conversations/{id}/tags/{tagId}": { delete: { tags: ["Conversations"], "x-opspilot-scope": "tags:write" } },
      "/tickets": { get: { tags: ["Tickets"], "x-opspilot-scope": "tickets:read" }, post: { tags: ["Tickets"], "x-opspilot-scope": "tickets:write" } },
      "/tickets/{id}": { get: { tags: ["Tickets"], "x-opspilot-scope": "tickets:read" }, patch: { tags: ["Tickets"], "x-opspilot-scope": "tickets:write" } },
      "/tasks": { get: { tags: ["Tasks"], "x-opspilot-scope": "tasks:read" }, post: { tags: ["Tasks"], "x-opspilot-scope": "tasks:write" } },
      "/tasks/{id}": { patch: { tags: ["Tasks"], "x-opspilot-scope": "tasks:write" } },
      "/ai/agents/{id}/invoke": { post: { tags: ["AI"], "x-opspilot-scope": "ai:invoke" } },
    },
  };
}

export const Route = createFileRoute("/api/v1/openapi.json")({
  server: {
    handlers: {
      GET: async () => new Response(JSON.stringify(buildSpec(), null, 2), {
        headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=300" },
      }),
    },
  },
});
