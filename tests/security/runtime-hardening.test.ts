// Exercise real handlers and Supabase query construction with a fake HTTP transport.
// No production DB, email, AI, or webhook requests are made.
import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { runInNewContext } from "node:vm";
import { grantsAccess } from "@/lib/billing/subscription-policy";
import { checkUsageLimit as checkEntitlement } from "@/lib/billing/entitlements.server";
import { checkUsageLimit, getCurrentPeriodUsage } from "@/lib/billing/usage.server";
import { consumeRate, clientIp } from "@/lib/portal/portal.server";
import { listPortalConversations } from "@/lib/portal/portal-data.server";
import { notifyEscalation } from "@/lib/notifications/escalation.server";
import { validateWebhookUrl } from "@/lib/webhooks/url-guard.server";
import { isOriginAllowed } from "@/lib/chat/widget.server";
import { Route as SessionRoute } from "@/routes/api.public.chat.session";
import { Route as LoaderRoute } from "@/routes/api.public.widget[.]js";
import { withApi } from "@/lib/api-v1/handler.server";
import { generateKey } from "@/lib/api-keys/api-keys.server";

const org = "11111111-1111-4111-8111-111111111111";
const channel = "22222222-2222-4222-8222-222222222222";
const future = new Date(Date.now() + 86400_000).toISOString();
const past = new Date(Date.now() - 86400_000).toISOString();
type Call = { url: URL; method: string; body: any };
let calls: Call[];
let respond: (call: Call) => Response | Promise<Response>;
const env = { ...process.env };

beforeEach(() => {
  process.env.SUPABASE_URL = "https://supabase.invalid";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role";
  process.env.WIDGET_HMAC_SECRET = "test-widget-secret";
  process.env.API_KEY_PEPPER = "runtime-tests-only-pepper";
  calls = [];
  respond = ({ url }) => { throw new Error(`Unexpected test request: ${url.pathname}`); };
  spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const call = { url: new URL(input instanceof Request ? input.url : String(input)), method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null };
    calls.push(call);
    return respond(call);
  });
  spyOn(console, "warn").mockImplementation(() => {});
  spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  // Restore spies, but keep the cached Supabase client's test host inert.
  (globalThis.fetch as any).mockRestore();
  (console.warn as any).mockRestore();
  (console.error as any).mockRestore();
  for (const key of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "WIDGET_HMAC_SECRET", "API_KEY_PEPPER"]) {
    if (env[key] === undefined) delete process.env[key]; else process.env[key] = env[key];
  }
});

function reply(data: unknown, status = 200) { return Response.json(data, { status }); }
function subscription(status: string, valueType: string) {
  respond = ({ url }) => url.pathname.endsWith("organization_subscriptions")
    ? reply({ status, current_period_end: future, trial_end: future, cancel_at_period_end: false })
    : url.pathname.endsWith("billing_effective_entitlement")
      ? reply([{ value_type: valueType, num_value: 100, plan_code: "pro", source: "plan", subscription_status: status }])
      : reply(0);
}

test("expired, missing, and malformed paid/trial windows deny access", () => {
  for (const end of [past, null, "invalid", new Date().toISOString()]) {
    for (const status of ["active", "trialing"] as const) {
      expect(grantsAccess({ status, current_period_end: end, trial_end: end, cancel_at_period_end: false })).toBe(false);
    }
  }
  expect(grantsAccess({ status: "internal", current_period_end: null, trial_end: null, cancel_at_period_end: false })).toBe(true);
});

test("both usage helpers honor subscription denial for numeric and unlimited plans", async () => {
  for (const status of ["unpaid", "paused", "incomplete"]) {
    for (const type of ["number", "unlimited"]) {
      subscription(status, type);
      expect((await checkUsageLimit(org, "api_requests")).allowed).toBe(false);
      expect((await checkEntitlement(org, "api_requests", 0)).allowed).toBe(false);
    }
  }
  expect(calls.some(c => c.url.pathname.endsWith("billing_usage_current_period"))).toBe(false);
  subscription("active", "number");
  expect((await checkUsageLimit(org, "api_requests")).allowed).toBe(true);
});

test("usage lookup errors cannot turn into zero usage", async () => {
  for (const result of [reply({ message: "offline" }, 503), reply(null), reply("bad"), reply(-1)]) {
    respond = () => result.clone();
    await expect(getCurrentPeriodUsage(org, "api_requests")).rejects.toThrow();
  }
});

test("portal limits fail closed on an unavailable or malformed counter", async () => {
  for (const result of [reply({ message: "offline" }, 503), reply(null), reply(-1)]) {
    respond = () => result.clone();
    expect((await consumeRate(org, "ip:test", "ai_ask", 60, 10)).allowed).toBe(false);
  }
  respond = () => reply(10);
  expect((await consumeRate(org, "ip:test", "ai_ask", 60, 10)).allowed).toBe(true);
});

test("Cloudflare's client IP takes precedence over spoofable forwarding input", () => {
  expect(clientIp(new Request("https://app.test", { headers: { "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "attacker-input" } }))).toBe("203.0.113.7");
});

function widget() {
  return { enabled: true, allowed_domains: ["customer.test"], channel_account: { id: channel, organization_id: org, status: "active" } };
}

test("chat creation rejects excess requests before allocating rows", async () => {
  respond = ({ url }) => url.pathname.endsWith("chat_widget_settings") ? reply(widget()) : reply(21);
  const result = await SessionRoute.options.server!.handlers!.POST!({ request: new Request("https://app.test/api/public/chat/session", {
    method: "POST", headers: { origin: "https://customer.test", "content-type": "application/json", "cf-connecting-ip": "203.0.113.7" },
    body: JSON.stringify({ publicKey: "pk_test_widget" }),
  }) } as any);
  expect(result.status).toBe(429);
  expect(calls.filter(c => c.method === "POST").every(c => c.url.pathname.includes("/rpc/"))).toBe(true);
  expect(calls.find(c => c.url.pathname.endsWith("portal_rate_limit_consume"))?.body._bucket_key).toContain(channel);
});

test("portal previews exclude internal notes and internal message counts", async () => {
  respond = ({ url }) => {
    const select = url.searchParams.get("select") ?? "";
    const visible = url.searchParams.get("messages.is_internal") === "eq.false" && url.searchParams.get("messages.kind") === "in.(customer,agent,ai)";
    const row: any = { id: "conversation", subject: "Support", messages: visible ? [{ body: "Public reply", created_at: future }] : [{ body: "INTERNAL SECRET", created_at: future }] };
    if (select.includes("last_message_preview")) row.last_message_preview = "INTERNAL SECRET";
    if (select.includes("message_count")) row.message_count = 99;
    return reply([row]);
  };
  const list = await listPortalConversations({ organizationId: org, customerId: channel });
  expect(JSON.stringify(list)).not.toContain("INTERNAL SECRET");
  expect(list[0].last_message_preview).toBe("Public reply");
  expect(list[0]).not.toHaveProperty("message_count");
  expect(calls[0].url.searchParams.get("messages.limit")).toBe("1");
  expect(calls[0].url.searchParams.get("customer_id")).toBe(`eq.${channel}`);
  expect(calls[0].url.searchParams.get("organization_id")).toBe(`eq.${org}`);
});

test("SSRF guard blocks dotted internal DNS and the whole IPv6 link-local range", () => {
  for (const url of ["https://localhost./x", "https://metadata.google.internal./x", "https://[fe90::1]/x", "https://[febf::1]/x"]) {
    expect(() => validateWebhookUrl(url)).toThrow();
  }
  expect(validateWebhookUrl("https://api.example.com/hook")).toBe("https://api.example.com/hook");
});

test("Slack settings written outside the UI cannot target arbitrary hosts", async () => {
  for (const target of ["https://127.0.0.1", "https://hooks.slack.com.evil.test/services/a", "https://evil.test/services/a"]) {
    calls = [];
    respond = ({ url }) => url.hostname === "supabase.invalid"
      ? reply({ notify_on_escalation: true, notification_email: null, slack_webhook_url: target }) : reply({});
    await notifyEscalation({ orgId: org, conversationId: channel, reason: "test" });
    expect(calls.every(c => c.url.hostname === "supabase.invalid")).toBe(true);
  }
});

test("valid Slack delivery has a timeout and rejects redirects", async () => {
  respond = ({ url }) => url.hostname === "supabase.invalid"
    ? reply({ notify_on_escalation: true, notification_email: null, slack_webhook_url: "https://hooks.slack.com/services/test/only" }) : reply({});
  await notifyEscalation({ orgId: org, conversationId: channel, reason: "test" });
  const sent = (globalThis.fetch as any).mock.calls.find(([input]: any[]) => String(input).startsWith("https://hooks.slack.com/"));
  expect(sent?.[1].redirect).toBe("error");
  expect(sent?.[1].signal).toBeInstanceOf(AbortSignal);
});

test("unrelated hosted previews and non-HTTP origins are not trusted", () => {
  expect(isOriginAllowed("https://attacker.lovable.dev", ["customer.test"])).toBe(false);
  expect(isOriginAllowed("https://mine.lovable.dev", ["mine.lovable.dev"])).toBe(true);
  expect(isOriginAllowed("ftp://customer.test", ["customer.test"])).toBe(false);
});

test("widget loader accepts messages only from its own iframe and sends no URL token", async () => {
  const response = await LoaderRoute.options.server!.handlers!.GET!({ request: new Request("https://app.test/api/public/widget.js") } as any);
  const script = await response.text();
  const listeners: Record<string, Function> = {};
  const stored: string[] = [];
  const frame: any = { style: {}, contentWindow: { postMessage() {} } };
  const button: any = { style: {}, setAttribute() {}, addEventListener(type: string, fn: Function) { listeners[type] = fn; } };
  const window = { addEventListener(type: string, fn: Function) { listeners[type] = fn; } };
  runInNewContext(script, { window, document: { currentScript: { getAttribute: () => "pk_test" }, createElement: (name: string) => name === "iframe" ? frame : button, readyState: "complete", body: { appendChild() {} } }, location: { origin: "https://customer.test", href: "https://customer.test/help" }, localStorage: { getItem: () => "PRIVATE_TOKEN", setItem: (_: string, value: string) => stored.push(value) }, console });
  for (const [origin, source] of [["https://evil.test", frame.contentWindow], ["https://app.test", {}]]) {
    listeners.message({ origin, source, data: { type: "opspilot:token", token: "ATTACKER_TOKEN" } });
  }
  expect(stored).toEqual([]);
  listeners.message({ origin: "https://app.test", source: frame.contentWindow, data: { type: "opspilot:token", token: "VALID_TOKEN" } });
  expect(stored).toEqual(["VALID_TOKEN"]);
  listeners.click();
  expect(frame.src).not.toContain("token=");
  expect(new URL(frame.src).searchParams.get("parentOrigin")).toBe("https://customer.test");
});

function apiTransport(key: ReturnType<typeof generateKey>, usageFailure = false) {
  respond = ({ url, method }) => {
    const path = url.pathname.split("/").pop();
    if (path === "api_keys") return reply({ id: channel, organization_id: org, scopes: ["customers:read"], status: "active", key_prefix: key.prefix });
    if (path === "api_key_credentials") return reply({ key_hash: key.keyHash });
    if (path === "organization_subscriptions") return reply({ status: "active", current_period_end: future, trial_end: null });
    if (path === "billing_effective_entitlement") return reply([{ value_type: "number", num_value: 100, plan_code: "pro", source: "plan" }]);
    if (path === "billing_usage_current_period") return usageFailure ? reply({ message: "offline" }, 503) : reply(0);
    if (path === "billing_current_period") return reply([{ period_start: past, period_end: future }]);
    if (path === "billing_usage_ledger" && method === "POST") return reply(null, 201);
    return reply(1);
  };
}

test("API handler returns 503 before executing when billing usage is unavailable", async () => {
  const key = generateKey();
  apiTransport(key, true);
  let executed = false;
  const handler = withApi({ scope: "customers:read", bucket: "read", method: "GET", endpoint: "GET /customers" }, async () => { executed = true; return reply({}); });
  const result = await handler({ request: new Request("https://app.test/api/v1/customers", { headers: { authorization: `Bearer ${key.fullKey}` } }), params: {} });
  expect(result.status).toBe(503);
  expect(executed).toBe(false);
});

test("repeating a header on non-idempotent API reads cannot bypass usage metering", async () => {
  const key = generateKey();
  apiTransport(key);
  const handler = withApi({ scope: "customers:read", bucket: "read", method: "GET", endpoint: "GET /customers" }, async () => reply({}));
  for (let i = 0; i < 2; i++) {
    const result = await handler({ request: new Request("https://app.test/api/v1/customers", { headers: { authorization: `Bearer ${key.fullKey}`, "idempotency-key": "repeated" } }), params: {} });
    expect(result.status).toBe(200);
  }
  await new Promise(resolve => setTimeout(resolve, 0));
  const keys = calls.filter(c => c.url.pathname.endsWith("billing_usage_ledger")).map(c => c.body.idempotency_key);
  expect(keys).toHaveLength(2);
  expect(new Set(keys).size).toBe(2);
});

test("required widget identity is collected before any session allocation", async () => {
  respond = () => reply({ ...widget(), require_name: true, require_email: true });
  const result = await SessionRoute.options.server!.handlers!.POST!({ request: new Request("https://app.test/api/public/chat/session", {
    method: "POST", headers: { origin: "https://customer.test", "content-type": "application/json" }, body: JSON.stringify({ publicKey: "pk_test_widget" }),
  }) } as any);
  expect((await result.json()).requiresIdentity).toBe(true);
  expect(calls).toHaveLength(1);
});
