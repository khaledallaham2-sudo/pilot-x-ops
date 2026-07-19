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
  automation_runs:       "automation_runs",
  api_requests:          "api_requests",
  webhook_deliveries:    "webhook_deliveries",
  monthly_conversations: "monthly_conversations",
} as const;

export type MetricKey = keyof typeof METRICS;

/** Stable error codes surfaced to clients / API responses. */
export const BILLING_ERROR = {
  subscription_required: "subscription_required",
  feature_not_available: "feature_not_available",
  plan_limit_reached:    "plan_limit_reached",
  usage_limit_reached:   "usage_limit_reached",
} as const;

export type BillingErrorCode = (typeof BILLING_ERROR)[keyof typeof BILLING_ERROR];
