// Phase 6 · Stage D — canonical feature and metric keys.
//
// Every server-side entitlement check MUST use a key from this file. Never
// key off plan names ("if plan === 'pro'") — features are decoupled from
// commercial packaging on purpose so pricing can change without touching
// authorization logic.

export const FEATURES = {
  // Channels
  email_channel:      "email_channel",
  live_chat:          "live_chat",
  customer_portal:    "customer_portal",
  // AI
  ai_copilot:         "ai_copilot",
  ai_agents:          "ai_agents",
  ai_first:           "ai_first",
  fully_automated_ai: "fully_automated_ai",
  // Knowledge / automation
  knowledge_base:     "knowledge_base",
  automations:        "automations",
  // Developer platform
  api_access:         "api_access",
  webhooks:           "webhooks",
  n8n:                "n8n",
  // Analytics
  analytics:          "analytics",
  advanced_analytics: "advanced_analytics",
  // Misc
  custom_domains:     "custom_domains",
} as const;

export type BooleanFeatureKey = keyof typeof FEATURES;

/** Numeric metrics gated by plan limits (see checkUsageLimit). */
export const METRICS = {
  team_seats:            "team_seats",
  active_ai_agents:      "active_ai_agents",
  ai_interactions:       "ai_interactions",
  ai_input_tokens:       "ai_input_tokens",
  ai_output_tokens:      "ai_output_tokens",
  ai_estimated_cost:     "ai_estimated_cost",   // USD, ledger stores millicents (BIGINT)
  automation_runs:       "automation_runs",
  api_requests:          "api_requests",
  webhook_deliveries:    "webhook_deliveries",
  monthly_conversations: "monthly_conversations",
  knowledge_storage:     "knowledge_storage",   // MB
} as const;

export type MetricKey = keyof typeof METRICS;

/**
 * Metric classification:
 *  - "counter": additive over the billing period. Backed by the append-only
 *    `billing_usage_ledger`. Current usage = SUM(quantity) within period.
 *  - "gauge":   point-in-time count derived from live state (e.g. active
 *    seats, active AI agents, KB storage). Not written to the ledger.
 *
 * Enforcement helpers dispatch on this classification to fetch the correct
 * current usage before consulting entitlements.
 */
export const METRIC_KIND: Record<MetricKey, "counter" | "gauge"> = {
  team_seats:            "gauge",
  active_ai_agents:      "gauge",
  knowledge_storage:     "gauge",
  ai_interactions:       "counter",
  ai_input_tokens:       "counter",
  ai_output_tokens:      "counter",
  ai_estimated_cost:     "counter",
  automation_runs:       "counter",
  api_requests:          "counter",
  webhook_deliveries:    "counter",
  monthly_conversations: "counter",
};

/** Denomination note for ai_estimated_cost: the ledger stores millicents. */
export const AI_COST_LEDGER_SCALE = 100_000; // 1 USD → 100_000 units

/** Stable error codes surfaced to clients / API responses. */
export const BILLING_ERROR = {
  subscription_required: "subscription_required",
  feature_not_available: "feature_not_available",
  plan_limit_reached:    "plan_limit_reached",
  usage_limit_reached:   "usage_limit_reached",
} as const;

export type BillingErrorCode = (typeof BILLING_ERROR)[keyof typeof BILLING_ERROR];
