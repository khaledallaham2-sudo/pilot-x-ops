// Client-safe. Curated n8n workflow recipes shown in the Developer hub.
//
// Rules:
//   - Do NOT claim any listed third-party integration is native OpsPilot.
//     Every non-native tool is orchestrated *through n8n*.
//   - Payload examples never include `organization_id` — API key scope
//     provides authority. Never include real credentials.
//   - Suggested scopes follow least-privilege: choose the smallest set the
//     workflow can succeed with.
import type { ApiScope } from "@/lib/api-keys/scopes";

export interface N8nRecipe {
  id: string;
  title: string;
  summary: string;
  trigger: {
    kind: "opspilot_webhook";
    event_types: string[];
  };
  actions: string[];
  // The scopes the OpsPilot API key needs, in addition to signed webhooks.
  suggested_scopes: readonly ApiScope[];
  // Extra guidance shown under the recipe.
  notes?: string;
}

export const N8N_RECIPES: readonly N8nRecipe[] = [
  {
    id: "urgent-ticket-slack",
    title: "Urgent Ticket → Slack",
    summary: "Post urgent tickets to a Slack channel with subject, priority, and a link back to OpsPilot.",
    trigger: { kind: "opspilot_webhook", event_types: ["ticket.created", "ticket.updated"] },
    actions: [
      "Filter: payload.priority === 'urgent'",
      "Slack node → chat.postMessage",
    ],
    suggested_scopes: ["tickets:read"],
    notes: "Slack is orchestrated via n8n's Slack node — OpsPilot does not have a native Slack app.",
  },
  {
    id: "ai-escalation-manager",
    title: "AI Escalation → Notify Manager",
    summary: "When the AI escalates a conversation, email or Slack the on-call manager and pin the conversation.",
    trigger: { kind: "opspilot_webhook", event_types: ["ai.escalated", "conversation.escalated"] },
    actions: [
      "n8n Send Email / Slack node",
      "OpsPilot API → POST /api/v1/tasks (assign to on-call)",
    ],
    suggested_scopes: ["tasks:write", "conversations:read"],
  },
  {
    id: "new-customer-crm",
    title: "New Customer → CRM",
    summary: "Mirror new OpsPilot customers into HubSpot or Salesforce via n8n.",
    trigger: { kind: "opspilot_webhook", event_types: ["customer.created"] },
    actions: [
      "n8n HubSpot / Salesforce node → create contact",
    ],
    suggested_scopes: ["customers:read"],
    notes: "HubSpot and Salesforce are orchestrated via n8n. No first-party CRM sync ships in OpsPilot.",
  },
  {
    id: "new-customer-sheets",
    title: "New Customer → Google Sheets",
    summary: "Append every new customer to a growth-tracking spreadsheet.",
    trigger: { kind: "opspilot_webhook", event_types: ["customer.created"] },
    actions: ["n8n Google Sheets node → append row"],
    suggested_scopes: ["customers:read"],
  },
  {
    id: "conversation-closed-crm",
    title: "Conversation Closed → Update CRM",
    summary: "When a conversation closes, push the resolution summary into your CRM's activity feed.",
    trigger: { kind: "opspilot_webhook", event_types: ["conversation.closed"] },
    actions: [
      "OpsPilot API → GET /api/v1/conversations/:id (fetch summary + tags)",
      "n8n CRM node → log activity",
    ],
    suggested_scopes: ["conversations:read", "messages:read"],
  },
  {
    id: "low-csat-followup",
    title: "Low CSAT → Follow-Up Task",
    summary: "If a survey response drops below threshold, create a follow-up task assigned to the CSAT owner.",
    trigger: { kind: "opspilot_webhook", event_types: ["conversation.closed"] },
    actions: [
      "n8n Filter node → payload.csat < 3",
      "OpsPilot API → POST /api/v1/tasks",
    ],
    suggested_scopes: ["tasks:write"],
    notes: "CSAT is captured through your survey tool; this recipe is scaffolding.",
  },
  {
    id: "knowledge-gap-weekly",
    title: "Knowledge Gap → Weekly Report",
    summary: "Aggregate this week's knowledge gaps and email the KB owner every Monday.",
    trigger: { kind: "opspilot_webhook", event_types: ["knowledge_gap.created"] },
    actions: [
      "n8n Cron node (weekly)",
      "n8n Function → group gaps by topic",
      "n8n Email node → send digest",
    ],
    suggested_scopes: ["knowledge:read"],
  },
  {
    id: "shopify-order-context",
    title: "Shopify Order Question → Fetch Order Context",
    summary: "When a customer conversation mentions an order number, pull order details from Shopify and post them as an internal note.",
    trigger: { kind: "opspilot_webhook", event_types: ["message.customer_created"] },
    actions: [
      "n8n Function → extract order number",
      "n8n Shopify node → fetch order",
      "OpsPilot API → POST /api/v1/conversations/:id/notes",
    ],
    suggested_scopes: ["messages:write", "conversations:read"],
    notes: "Shopify integration is delivered through n8n — no native OpsPilot Shopify app.",
  },
  {
    id: "portal-request-slack",
    title: "Portal Support Request → Slack Alert",
    summary: "Alert the support team in Slack every time a customer files a new portal support request.",
    trigger: { kind: "opspilot_webhook", event_types: ["portal.support_request_created"] },
    actions: ["n8n Slack node → chat.postMessage"],
    suggested_scopes: ["conversations:read"],
  },
];

/** Recommend scopes for a chosen recipe id. */
export function recommendedScopes(recipeId: string): readonly ApiScope[] {
  return N8N_RECIPES.find(r => r.id === recipeId)?.suggested_scopes ?? [];
}
