// Developer UI + integrations status logic tests.
// These tests exercise pure functions used by the Developer hub and the
// Integrations marketplace so we can guarantee:
//   - status resolution never returns a positive state without evidence
//   - scope catalog is stable and restricted set is respected
//   - n8n recipes reference only valid API scopes and non-empty event types
//   - no recipe leaks organization_id / credentials in its payload examples
import { describe, expect, it } from "vitest";
import { INTEGRATION_CATALOG, resolveStatus, statusLabel } from "@/lib/integrations/catalog";
import { N8N_RECIPES } from "@/lib/developer/n8n-recipes";
import { API_SCOPES, ALL_SCOPE_IDS, RESTRICTED_SCOPES, isRestrictedScope } from "@/lib/api-keys/scopes";

const NEUTRAL_SIGNALS = {
  hasChannels: false, hasHealthyChannel: false, hasFailingChannel: false,
  hasApiKey: false, hasWebhookEndpoint: false, hasHealthyWebhook: false, hasFailingWebhook: false,
};

describe("integrations catalog status resolver", () => {
  it("email is 'not_configured' with no channel", () => {
    const email = INTEGRATION_CATALOG.find(i => i.id === "email")!;
    expect(resolveStatus(email, NEUTRAL_SIGNALS)).toBe("not_configured");
  });

  it("email is 'configured' when a channel exists but is not healthy", () => {
    const email = INTEGRATION_CATALOG.find(i => i.id === "email")!;
    expect(resolveStatus(email, { ...NEUTRAL_SIGNALS, hasChannels: true })).toBe("configured");
  });

  it("email is 'healthy' when the channel is healthy", () => {
    const email = INTEGRATION_CATALOG.find(i => i.id === "email")!;
    expect(resolveStatus(email, { ...NEUTRAL_SIGNALS, hasChannels: true, hasHealthyChannel: true })).toBe("healthy");
  });

  it("failing dominates healthy for the same integration", () => {
    const email = INTEGRATION_CATALOG.find(i => i.id === "email")!;
    expect(resolveStatus(email, {
      ...NEUTRAL_SIGNALS, hasChannels: true, hasHealthyChannel: true, hasFailingChannel: true,
    })).toBe("failing");
  });

  it("n8n is 'available' with only a webhook OR only an API key — not both", () => {
    const n8n = INTEGRATION_CATALOG.find(i => i.id === "n8n")!;
    expect(resolveStatus(n8n, { ...NEUTRAL_SIGNALS, hasWebhookEndpoint: true })).toBe("available");
    expect(resolveStatus(n8n, { ...NEUTRAL_SIGNALS, hasApiKey: true })).toBe("available");
  });

  it("n8n becomes 'configured' only when both webhook AND API key exist", () => {
    const n8n = INTEGRATION_CATALOG.find(i => i.id === "n8n")!;
    expect(resolveStatus(n8n, { ...NEUTRAL_SIGNALS, hasWebhookEndpoint: true, hasApiKey: true })).toBe("configured");
  });

  it("api-keys entry is 'available' with no keys, 'configured' when a key exists", () => {
    const ak = INTEGRATION_CATALOG.find(i => i.id === "api-keys")!;
    expect(resolveStatus(ak, NEUTRAL_SIGNALS)).toBe("available");
    expect(resolveStatus(ak, { ...NEUTRAL_SIGNALS, hasApiKey: true })).toBe("configured");
  });

  it("marketplace-only entries stay at their declared base status", () => {
    const shopify = INTEGRATION_CATALOG.find(i => i.id === "shopify")!;
    const gmail = INTEGRATION_CATALOG.find(i => i.id === "gmail")!;
    expect(resolveStatus(shopify, NEUTRAL_SIGNALS)).toBe("via_n8n");
    expect(resolveStatus(gmail, NEUTRAL_SIGNALS)).toBe("coming_soon");
  });

  it("statusLabel returns a UI-safe tone for every status", () => {
    for (const s of ["healthy", "configured", "available", "degraded", "failing", "via_n8n", "coming_soon", "not_configured"] as const) {
      const { label, tone } = statusLabel(s);
      expect(label.length).toBeGreaterThan(0);
      expect(["positive", "warning", "danger", "neutral", "muted"]).toContain(tone);
    }
  });
});

describe("n8n recipes", () => {
  it("every recipe declares at least one event type and one action", () => {
    for (const r of N8N_RECIPES) {
      expect(r.trigger.event_types.length).toBeGreaterThan(0);
      expect(r.actions.length).toBeGreaterThan(0);
    }
  });

  it("every recipe's suggested scopes are valid, real API scopes", () => {
    const valid = new Set<string>(ALL_SCOPE_IDS);
    for (const r of N8N_RECIPES) {
      for (const s of r.suggested_scopes) {
        expect(valid.has(s)).toBe(true);
      }
    }
  });

  it("no recipe leaks organization_id, api keys, or bearer tokens in its example text", () => {
    const forbidden = [/organization_id/i, /opk_(live|test)/i, /bearer\s+[a-z0-9]/i];
    for (const r of N8N_RECIPES) {
      const blob = [r.title, r.summary, r.notes ?? "", ...r.actions].join(" ");
      for (const rx of forbidden) expect(rx.test(blob)).toBe(false);
    }
  });

  it("recipes never over-request restricted scopes without a written justification", () => {
    // Restricted scopes require owner/admin. No current recipe needs them —
    // if that ever changes, the recipe must include a `notes` explaining
    // why the elevated grant is necessary.
    for (const r of N8N_RECIPES) {
      const hasRestricted = r.suggested_scopes.some(s => isRestrictedScope(s));
      if (hasRestricted) {
        expect(r.notes ?? "").toMatch(/restrict|admin|owner/i);
      }
    }
  });
});

describe("scope catalog stability", () => {
  it("restricted scope set is a strict subset of the catalog", () => {
    const all = new Set<string>(API_SCOPES.map(s => s.id));
    for (const r of RESTRICTED_SCOPES) expect(all.has(r)).toBe(true);
  });

  it("every scope has a group and description", () => {
    for (const s of API_SCOPES) {
      expect(s.group.length).toBeGreaterThan(0);
      expect(s.desc.length).toBeGreaterThan(0);
    }
  });
});
