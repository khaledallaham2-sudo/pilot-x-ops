#!/usr/bin/env bun
/**
 * OpsPilot — Demo Organization Seeder (DEMO ONLY)
 * ------------------------------------------------
 * One-shot, idempotent, single-tenant seeder for buyer demos.
 *
 * Usage:
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
 *     bun run scripts/seed-demo-org.ts --org <organization_id> [--reset]
 *
 * Guarantees:
 *   - Refuses to run without an explicit --org UUID.
 *   - Only writes rows to the given organization_id.
 *   - Idempotent: re-running is a no-op (unless --reset is passed).
 *   - Uses neutral fictional data (Contoso, Fabrikam, Northwind, Globex, Initech).
 *   - Never invoked automatically by app code, migrations, or deploy.
 *
 * Reset / remove:
 *   bun run scripts/seed-demo-org.ts --org <organization_id> --reset
 *   The --reset flag deletes only rows previously created by this seeder
 *   (identified by the DEMO_MARKER prefix on names / titles / descriptions).
 */
import { createClient } from "@supabase/supabase-js";

const DEMO_MARKER = "[demo]";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
function has(name: string) { return process.argv.includes(name); }

const ORG_ID = arg("--org");
const RESET = has("--reset");

if (!ORG_ID || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ORG_ID)) {
  console.error("ERROR: --org <organization_id UUID> is required.");
  console.error("       This is a DEMO-ONLY seeder. It will refuse to run without an explicit org id.");
  process.exit(2);
}

const URL = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL || !KEY) {
  console.error("ERROR: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY env vars are required.");
  process.exit(2);
}

const db = createClient(URL, KEY, { auth: { persistSession: false } });

// Verify org exists before touching anything.
const { data: orgRow, error: orgErr } = await db
  .from("organizations")
  .select("id, name")
  .eq("id", ORG_ID)
  .maybeSingle();
if (orgErr) { console.error("Failed to look up organization:", orgErr.message); process.exit(1); }
if (!orgRow) { console.error(`Organization ${ORG_ID} not found — refusing to seed.`); process.exit(1); }

console.log(`\nOpsPilot demo seeder — org: ${orgRow.name} (${ORG_ID})`);
if (RESET) console.log("Mode: RESET (will remove previously seeded demo rows)\n");
else       console.log("Mode: SEED (idempotent)\n");

// ---------------- helpers ----------------
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const hoursAgo = (n: number) => new Date(Date.now() - n * 3_600_000).toISOString();

async function wipe(table: string, col: string) {
  const { error } = await db.from(table).delete().eq("organization_id", ORG_ID).like(col, `${DEMO_MARKER}%`);
  if (error && !/no rows/i.test(error.message)) console.warn(`  wipe ${table}.${col}:`, error.message);
}

if (RESET) {
  console.log("Removing prior demo rows…");
  // Order matters (FK). Messages -> conversations, tickets -> customers, etc.
  // For messages/tickets we filter via marker on parent conversation/customer.
  const { data: convs } = await db.from("conversations").select("id").eq("organization_id", ORG_ID).like("subject", `${DEMO_MARKER}%`);
  const { data: custs } = await db.from("customers").select("id").eq("organization_id", ORG_ID).like("full_name", `${DEMO_MARKER}%`);
  const convIds = (convs ?? []).map((c) => c.id);
  const custIds = (custs ?? []).map((c) => c.id);
  if (convIds.length) await db.from("messages").delete().in("conversation_id", convIds);
  if (convIds.length) await db.from("tickets").delete().in("conversation_id", convIds);
  await wipe("tickets", "title");
  await wipe("tasks", "title");
  await wipe("conversations", "subject");
  await wipe("customers", "full_name");
  await wipe("companies", "name");
  await wipe("ai_agents", "name");
  await wipe("knowledge_articles", "title");
  await wipe("automations", "name");
  console.log("Reset complete.\n");
  process.exit(0);
}

// ---------------- idempotency check ----------------
const { data: existing } = await db
  .from("companies")
  .select("id")
  .eq("organization_id", ORG_ID)
  .like("name", `${DEMO_MARKER}%`)
  .limit(1);
if (existing && existing.length > 0) {
  console.log("Demo data already present for this organization — nothing to do.");
  console.log("Pass --reset to remove it first, then re-run to reseed.\n");
  process.exit(0);
}

// ---------------- data ----------------
const COMPANIES = [
  { name: "Contoso Ltd",   domain: "contoso.example",   industry: "Retail",         size: "51-200" },
  { name: "Fabrikam Inc",  domain: "fabrikam.example",  industry: "Manufacturing",  size: "201-500" },
  { name: "Northwind Co",  domain: "northwind.example", industry: "Logistics",      size: "11-50" },
  { name: "Globex Group",  domain: "globex.example",    industry: "SaaS",           size: "501-1000" },
  { name: "Initech LLC",   domain: "initech.example",   industry: "Finance",        size: "11-50" },
];

const CUSTOMERS = [
  ["Ada Lovelace",     "ada@contoso.example",     0],
  ["Grace Hopper",     "grace@contoso.example",   0],
  ["Alan Turing",      "alan@contoso.example",    0],
  ["Katherine Johnson","kj@fabrikam.example",     1],
  ["Linus Carlsson",   "linus@fabrikam.example",  1],
  ["Mira Patel",       "mira@fabrikam.example",   1],
  ["Yusuf Adeyemi",    "yusuf@northwind.example", 2],
  ["Sana Rahimi",      "sana@northwind.example",  2],
  ["Diego Alvarez",    "diego@globex.example",    3],
  ["Elin Bergström",   "elin@globex.example",     3],
  ["Priya Nair",       "priya@globex.example",    3],
  ["Marcus Chen",      "marcus@initech.example",  4],
  ["Nora El-Amin",     "nora@initech.example",    4],
  ["Ken Watanabe",     "ken@initech.example",     4],
  ["Sofia Rossi",      "sofia@globex.example",    3],
] as const;

const CONVERSATION_SEEDS = [
  ["Order #10245 hasn't shipped", "email", "open", "high"],
  ["Refund status question", "chat", "open", "normal"],
  ["Invoice discrepancy for March", "email", "pending", "normal"],
  ["How do I change my plan?", "chat", "resolved", "low"],
  ["Password reset link not working", "email", "open", "high"],
  ["Bulk pricing for 500 seats", "email", "pending", "normal"],
  ["Integration with Slack broken", "chat", "open", "urgent"],
  ["Update billing address", "email", "resolved", "low"],
  ["Delivery arrived damaged", "email", "open", "high"],
  ["Cancel subscription", "chat", "pending", "normal"],
  ["Feature request: dark mode export", "email", "open", "low"],
  ["API rate limit questions", "chat", "resolved", "normal"],
  ["Missing item from order #10388", "email", "open", "high"],
  ["Duplicate charge on card", "chat", "pending", "urgent"],
  ["How do I invite my team?", "chat", "resolved", "low"],
  ["Enterprise SSO setup", "email", "open", "normal"],
  ["Product recommendation help", "chat", "resolved", "low"],
  ["Order tracking not updating", "email", "open", "normal"],
  ["Payment failed but card charged", "email", "open", "urgent"],
  ["Where is my receipt?", "chat", "resolved", "low"],
  ["Return label request", "email", "pending", "normal"],
  ["Bulk order discount inquiry", "email", "open", "normal"],
  ["Website checkout error", "chat", "resolved", "high"],
  ["Change delivery address", "email", "resolved", "low"],
  ["How to export data?", "chat", "resolved", "low"],
] as const;

const AI_AGENTS = [
  { name: "Aria — Support Concierge", role: "Customer Support AI", tone: "Warm, concise, empathetic", status: "active" as const },
  { name: "Nova — Ops Copilot",       role: "Operations AI",       tone: "Direct, professional",       status: "active" as const },
];

const ARTICLES = [
  { title: "Getting started with your account", body: "Welcome! Here's how to set up billing, invite teammates, and connect your first channel." },
  { title: "How to request a refund",           body: "Refunds are processed within 5-7 business days. Include your order ID when contacting support." },
  { title: "Shipping and delivery timelines",   body: "Standard shipping is 3-5 business days. Expedited is 1-2 business days. Tracking is emailed when your order ships." },
  { title: "Managing your subscription",        body: "You can upgrade, downgrade or cancel your subscription at any time from Settings → Billing." },
  { title: "Two-factor authentication",         body: "Enable 2FA in your security settings. We recommend an authenticator app rather than SMS." },
  { title: "Reset your password",               body: "Visit the login page and click 'Forgot password'. A secure link is emailed to you and expires in 1 hour." },
  { title: "API rate limits and best practices",body: "Free tier: 60 req/min. Growth: 600 req/min. Use cursor-based pagination and exponential backoff." },
  { title: "Contacting priority support",       body: "Priority support is available on Business and Enterprise plans, 24/7 via chat and email." },
];

const AUTOMATIONS = [
  { name: "Auto-tag VIP customers",         description: "When a message arrives from a VIP domain, tag the conversation and set priority to high." },
  { name: "Escalate unhappy customers",     description: "If sentiment is negative and the conversation is unassigned for 15 minutes, notify the on-call lead." },
  { name: "Auto-close resolved after 3d",   description: "Move resolved conversations to closed 3 days after resolution if no reply." },
];

// ---------------- write ----------------
console.log("Seeding…");

// Companies
const companyRows = COMPANIES.map((c) => ({ organization_id: ORG_ID, ...c, name: `${DEMO_MARKER} ${c.name}` }));
const { data: comps, error: compErr } = await db.from("companies").insert(companyRows).select("id");
if (compErr) { console.error("companies:", compErr.message); process.exit(1); }
const companyIds = comps!.map((c) => c.id);
console.log(`  ✓ ${companyIds.length} companies`);

// Customers
const custRows = CUSTOMERS.map(([full_name, email, cIdx]) => ({
  organization_id: ORG_ID,
  company_id: companyIds[cIdx as number],
  full_name: `${DEMO_MARKER} ${full_name}`,
  email,
  lifetime_value: Math.round(Math.random() * 9000 + 500),
}));
const { data: custs, error: custErr } = await db.from("customers").insert(custRows).select("id");
if (custErr) { console.error("customers:", custErr.message); process.exit(1); }
const customerIds = custs!.map((c) => c.id);
console.log(`  ✓ ${customerIds.length} customers`);

// AI agents
const agentRows = AI_AGENTS.map((a) => ({ organization_id: ORG_ID, ...a, name: `${DEMO_MARKER} ${a.name}` }));
const { error: agentErr } = await db.from("ai_agents").insert(agentRows);
if (agentErr) console.warn("  ai_agents:", agentErr.message); else console.log(`  ✓ ${agentRows.length} AI agents`);

// Knowledge articles
const artRows = ARTICLES.map((a, i) => ({
  organization_id: ORG_ID,
  title: `${DEMO_MARKER} ${a.title}`,
  body: a.body,
  slug: `demo-${i}-${a.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}`,
  visibility: "public" as const,
  status: "published" as const,
  published_at: daysAgo(20 - i),
}));
const { error: artErr } = await db.from("knowledge_articles").insert(artRows);
if (artErr) console.warn("  knowledge_articles:", artErr.message); else console.log(`  ✓ ${artRows.length} knowledge articles`);

// Automations
const autoRows = AUTOMATIONS.map((a) => ({
  organization_id: ORG_ID,
  name: `${DEMO_MARKER} ${a.name}`,
  description: a.description,
  status: "active" as const,
  trigger_type: "conversation.created",
  trigger_config: {},
  conditions: { match: "all", rules: [] },
  actions: [],
}));
const { error: autoErr } = await db.from("automations").insert(autoRows);
if (autoErr) console.warn("  automations:", autoErr.message); else console.log(`  ✓ ${autoRows.length} automations`);

// Conversations + messages + tickets
let convCount = 0, msgCount = 0, ticketCount = 0;
for (let i = 0; i < CONVERSATION_SEEDS.length; i++) {
  const [subject, channel, status, priority] = CONVERSATION_SEEDS[i];
  const custId = customerIds[i % customerIds.length];
  const created = daysAgo(30 - Math.floor((i / CONVERSATION_SEEDS.length) * 29));
  const { data: conv, error: cErr } = await db.from("conversations").insert({
    organization_id: ORG_ID,
    customer_id: custId,
    subject: `${DEMO_MARKER} ${subject}`,
    channel,
    status,
    priority,
    last_message_at: hoursAgo(Math.floor(Math.random() * 72)),
    last_message_preview: subject.slice(0, 80),
    message_count: 0,
    created_at: created,
    updated_at: created,
  }).select("id").single();
  if (cErr) { console.warn(`  conv ${i}:`, cErr.message); continue; }
  convCount++;

  const thread = [
    { kind: "customer" as const, body: `Hi, ${subject.toLowerCase()}. Could you help?` },
    { kind: "agent"    as const, body: `Thanks for reaching out — happy to help. Can you share more detail?` },
    { kind: "customer" as const, body: `Sure — this started around 2 hours ago. Reference #${1000 + i}.` },
  ];
  if (status === "resolved") thread.push({ kind: "agent" as const, body: `Great, that's now sorted. Marking this resolved — let us know if anything else comes up.` });

  const msgRows = thread.map((m, idx) => ({
    conversation_id: conv.id,
    organization_id: ORG_ID,
    kind: m.kind,
    body: m.body,
    author_name: m.kind === "customer" ? "Customer" : "Support",
    created_at: new Date(new Date(created).getTime() + idx * 30 * 60_000).toISOString(),
  }));
  const { error: mErr } = await db.from("messages").insert(msgRows);
  if (mErr) console.warn(`  msgs ${i}:`, mErr.message); else msgCount += msgRows.length;

  // Ticket for ~40% of conversations
  if (i % 5 < 2) {
    const tStatus = status === "resolved" ? "resolved" : (i % 3 === 0 ? "in_progress" : "open");
    const { error: tErr } = await db.from("tickets").insert({
      organization_id: ORG_ID,
      title: `${DEMO_MARKER} Follow-up: ${subject}`,
      description: `Ticket generated from conversation about "${subject}".`,
      status: tStatus,
      priority,
      customer_id: custId,
      conversation_id: conv.id,
      created_at: created,
    });
    if (tErr) console.warn(`  ticket ${i}:`, tErr.message); else ticketCount++;
  }
}
console.log(`  ✓ ${convCount} conversations, ${msgCount} messages, ${ticketCount} tickets`);

// Tasks
const TASKS = [
  ["Review weekend inbox backlog", "todo", "high"],
  ["Draft SLA policy for enterprise tier", "in_progress", "normal"],
  ["Update refund workflow doc", "todo", "normal"],
  ["Interview candidate: Support Lead", "todo", "high"],
  ["QA new Slack integration", "in_progress", "high"],
  ["Publish April changelog", "done", "low"],
  ["Retire legacy ticket macros", "todo", "low"],
  ["Sync with billing on failed charges", "in_progress", "urgent"],
];
const taskRows = TASKS.map(([title, tstatus, priority], i) => ({
  organization_id: ORG_ID,
  title: `${DEMO_MARKER} ${title}`,
  status: tstatus as "todo" | "in_progress" | "done",
  priority: priority as "low" | "normal" | "high" | "urgent",
  due_at: daysAgo(-((i % 7) + 1)), // upcoming
}));
const { error: taskErr } = await db.from("tasks").insert(taskRows);
if (taskErr) console.warn("  tasks:", taskErr.message); else console.log(`  ✓ ${taskRows.length} tasks`);

console.log("\n✅ Demo organization seeded.\n");
console.log("To remove:  bun run scripts/seed-demo-org.ts --org", ORG_ID, "--reset\n");
