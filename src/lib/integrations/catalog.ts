// Client-safe integration catalog. Statuses are derived at runtime from
// real backend state — never hardcoded to "connected".
//
// Real capabilities today:
//   n8n         — orchestration bridge (API keys + outbound webhooks)
//   API         — /api/v1/ external API (Stage D)
//   Webhooks    — signed outbound webhook platform (Stage B)
//   Email       — email channel accounts (channel_accounts + email settings)
//   Live Chat   — chat widget + visitor sessions
//   Portal      — customer portal
//
// Everything else is either "Via n8n" (achievable through n8n workflows) or
// "Coming soon" (no runtime integration exists yet).
export type IntegrationStatus =
  | "not_configured"
  | "configured"
  | "healthy"
  | "degraded"
  | "failing"
  | "available"
  | "via_n8n"
  | "coming_soon";

export type IntegrationCategory =
  | "Automation"
  | "Developer"
  | "Communication"
  | "CRM"
  | "Ecommerce"
  | "Billing"
  | "Productivity";

export interface IntegrationEntry {
  id: string;
  name: string;
  category: IntegrationCategory;
  description: string;
  /** Base status when no live state applies. Runtime state can override. */
  baseStatus: IntegrationStatus;
  /** Route to open when the user clicks "Configure" / "Open". */
  route?: string;
  /** True when the integration has a real, first-party runtime in this app. */
  native: boolean;
}

export const INTEGRATION_CATALOG: readonly IntegrationEntry[] = [
  // Automation
  { id: "n8n",       name: "n8n",              category: "Automation",    baseStatus: "available",     description: "Orchestrate 400+ tools using signed webhooks and the OpsPilot API.", route: "/app/developer/n8n", native: true },
  { id: "zapier",    name: "Zapier",           category: "Automation",    baseStatus: "coming_soon",   description: "No first-party Zapier app yet — use n8n or the External API directly.", native: false },
  // Developer
  { id: "api",       name: "OpsPilot API",     category: "Developer",     baseStatus: "available",     description: "Versioned REST API. Scopes, cursor pagination, idempotency, rate limits.", route: "/app/developer/docs", native: true },
  { id: "webhooks",  name: "Webhooks",         category: "Developer",     baseStatus: "available",     description: "Signed outbound events with retries, health, and delivery history.", route: "/app/developer/webhooks", native: true },
  { id: "api-keys",  name: "API Keys",         category: "Developer",     baseStatus: "available",     description: "Scoped, revocable API keys per workspace with one-time secret reveal.", route: "/app/developer/api-keys", native: true },
  // Communication
  { id: "email",     name: "Email",            category: "Communication", baseStatus: "not_configured",description: "Connect an inbound support address and outbound sending.", route: "/app/settings/channels", native: true },
  { id: "chat",      name: "Live Chat Widget", category: "Communication", baseStatus: "not_configured",description: "Embeddable widget with signed sessions and AI-assisted replies.", route: "/app/settings/widget", native: true },
  { id: "portal",    name: "Customer Portal",  category: "Communication", baseStatus: "not_configured",description: "Branded portal with magic-link auth, tickets, and public knowledge.", route: "/app/portal", native: true },
  { id: "slack",     name: "Slack",            category: "Communication", baseStatus: "via_n8n",       description: "Route escalations, tickets, and knowledge gaps to Slack via n8n.", route: "/app/developer/n8n", native: false },
  // CRM
  { id: "hubspot",   name: "HubSpot",          category: "CRM",           baseStatus: "via_n8n",       description: "Sync customers and conversations to HubSpot via n8n.", route: "/app/developer/n8n", native: false },
  { id: "salesforce",name: "Salesforce",       category: "CRM",           baseStatus: "via_n8n",       description: "Sync accounts and cases to Salesforce via n8n.", route: "/app/developer/n8n", native: false },
  // Ecommerce
  { id: "shopify",   name: "Shopify",          category: "Ecommerce",     baseStatus: "via_n8n",       description: "Fetch order context and route order questions using n8n.", route: "/app/developer/n8n", native: false },
  // Billing
  { id: "stripe",    name: "Stripe",           category: "Billing",       baseStatus: "via_n8n",       description: "Look up subscriptions and payments via n8n. Native Stripe coming later.", route: "/app/developer/n8n", native: false },
  // Productivity
  { id: "gmail",     name: "Gmail",            category: "Productivity",  baseStatus: "coming_soon",   description: "Direct Gmail integration is not implemented yet.", native: false },
  { id: "outlook",   name: "Outlook",          category: "Productivity",  baseStatus: "coming_soon",   description: "Direct Outlook integration is not implemented yet.", native: false },
  { id: "sheets",    name: "Google Sheets",    category: "Productivity",  baseStatus: "via_n8n",       description: "Export events to Google Sheets via n8n.", route: "/app/developer/n8n", native: false },
];

/** Semantic labels for the UI. Never surfaces internal enum values. */
export function statusLabel(s: IntegrationStatus): { label: string; tone: "positive" | "warning" | "danger" | "neutral" | "muted" } {
  switch (s) {
    case "healthy":         return { label: "Healthy",        tone: "positive" };
    case "configured":      return { label: "Configured",     tone: "positive" };
    case "available":       return { label: "Available",      tone: "positive" };
    case "degraded":        return { label: "Degraded",       tone: "warning" };
    case "failing":         return { label: "Failing",        tone: "danger" };
    case "via_n8n":         return { label: "Via n8n",        tone: "neutral" };
    case "coming_soon":     return { label: "Coming soon",    tone: "muted" };
    case "not_configured":  return { label: "Not configured", tone: "muted" };
  }
}

/**
 * Resolve final status from base + observed runtime signals.
 * Never returns a positive state without underlying evidence.
 */
export function resolveStatus(entry: IntegrationEntry, signals: {
  hasChannels?: boolean;
  hasHealthyChannel?: boolean;
  hasFailingChannel?: boolean;
  hasApiKey?: boolean;
  hasWebhookEndpoint?: boolean;
  hasHealthyWebhook?: boolean;
  hasFailingWebhook?: boolean;
}): IntegrationStatus {
  switch (entry.id) {
    case "email":
    case "chat":
    case "portal":
      if (signals.hasFailingChannel) return "failing";
      if (signals.hasHealthyChannel) return "healthy";
      if (signals.hasChannels) return "configured";
      return "not_configured";
    case "webhooks":
      if (signals.hasFailingWebhook) return "failing";
      if (signals.hasHealthyWebhook) return "healthy";
      if (signals.hasWebhookEndpoint) return "configured";
      return "available";
    case "api":
    case "api-keys":
      return signals.hasApiKey ? "configured" : "available";
    case "n8n":
      // n8n is "configured" only if at least one webhook endpoint AND at
      // least one API key exist. Merely saving a URL is not a connection.
      if (signals.hasWebhookEndpoint && signals.hasApiKey) {
        if (signals.hasFailingWebhook) return "failing";
        if (signals.hasHealthyWebhook) return "healthy";
        return "configured";
      }
      return "available";
    default:
      return entry.baseStatus;
  }
}
