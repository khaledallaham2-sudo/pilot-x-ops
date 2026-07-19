// Client-safe registry: allowlists for triggers, condition fields, operators,
// action types, and template variables. Never widen these without a security
// review — every entry expands the trust surface of user-editable JSON.

export const TRIGGER_TYPES = [
  "conversation.created",
  "conversation.escalated",
  "conversation.closed",
  "message.customer_created",
  "ticket.created",
  "ticket.updated",
  "customer.created",
  "tag.added",
  "ai.escalated",
  "knowledge_gap.created",
  "portal.support_request_created",
  "portal.customer_replied",
] as const;
export type TriggerType = (typeof TRIGGER_TYPES)[number];

// Condition fields: (dotted path, expected primitive type). Only these dotted
// paths may appear in a condition rule. The engine resolves them against the
// event payload / hydrated context — never against arbitrary object graphs.
export const CONDITION_FIELDS = {
  "event.type": "string",
  "conversation.channel": "string",
  "conversation.priority": "string",
  "conversation.status": "string",
  "conversation.ai_mode": "string",
  "conversation.subject": "string",
  "customer.email": "string",
  "customer.company_id": "string",
  "customer.tags": "string[]",
  "ticket.priority": "string",
  "ticket.status": "string",
  "message.sentiment": "string",
  "message.intent": "string",
  "message.preview": "string",
  "ai.confidence": "number",
  "ai.escalation_reason": "string",
} as const;
export type ConditionField = keyof typeof CONDITION_FIELDS;

export const OPERATORS_FOR_TYPE: Record<string, ReadonlyArray<string>> = {
  string: ["equals", "not_equals", "contains", "not_contains", "starts_with", "ends_with", "in", "not_in", "exists", "not_exists"],
  number: ["equals", "not_equals", "greater_than", "less_than", "exists", "not_exists"],
  "string[]": ["contains", "not_contains", "in", "not_in", "exists", "not_exists"],
};

export const ACTION_TYPES = [
  "assign_user",
  "assign_team",
  "set_priority",
  "set_status",
  "add_tag",
  "remove_tag",
  "create_ticket",
  "create_task",
  "create_notification",
  "add_internal_note",
  "escalate_conversation",
  "set_ai_mode",
  "send_webhook",
  "run_n8n_workflow",
] as const;
export type ActionType = (typeof ACTION_TYPES)[number];

// Template variable allowlist. The renderer walks only these keys against the
// context object; unknown expressions render as an empty string.
export const TEMPLATE_VARS = [
  "event.type",
  "event.id",
  "customer.id",
  "customer.name",
  "customer.email",
  "customer.company_id",
  "conversation.id",
  "conversation.subject",
  "conversation.channel",
  "conversation.priority",
  "conversation.status",
  "ticket.id",
  "ticket.title",
  "ticket.priority",
  "ticket.status",
  "message.id",
  "message.preview",
] as const;

export const MAX_ACTIONS_PER_AUTOMATION = 15;
export const MAX_CONDITIONS_PER_AUTOMATION = 20;
export const MAX_AUTOMATIONS_PER_EVENT = 25;
export const MAX_CHAIN_DEPTH = 8;
export const MAX_WEBHOOK_ACTIONS_PER_CHAIN = 10;
