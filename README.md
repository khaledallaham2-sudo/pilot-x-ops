# OpsPilot

An AI-native operating system for customer operations: unified inbox, AI
agents, knowledge base, automations, CRM, ticketing, a branded customer
portal, a versioned public API, webhooks, and Stripe-powered billing.

Built on TanStack Start (React 19 + Vite 8), Supabase (Auth / Postgres +
pgvector / Realtime / RLS), Lovable AI Gateway (Gemini), Resend, and
Stripe. Multi-tenant by construction — every row is scoped by
`organization_id` and gated by Row-Level Security.

---

## 1. Local setup

```bash
bun install
bun run dev              # http://localhost:8080
bun test                 # full security + integration suite
bun run typecheck       # typecheck
bun run build            # production build
```

Node 20+ / Bun 1.1+ recommended. The dev server is Vite; TanStack Start
handles SSR + server functions.

## 2. Environment variables

Copy `.env.example` to `.env` and fill in the values that are not managed
for you by the hosting platform. On Lovable Cloud, `SUPABASE_*` and
`VITE_SUPABASE_*` are injected automatically; runtime secrets (Stripe,
Resend, encryption keys, worker bearer) are managed via the platform's
secret store, **not** the committed `.env`. See `.env.example` for the
complete list and format of every variable OpsPilot reads.

Never commit a real `.env` — `.gitignore` excludes it.

## 3. Database & Supabase

- Schema lives under `supabase/migrations/*.sql` and is applied in
  timestamp order. Apply each migration once; forward repair migrations are additive.
- Every `public` table has RLS enabled and explicit `GRANT`s (see
  `<public-schema-grants>` conventions).
- Extensions used: `pgcrypto`, `pgvector`, `pg_cron` (for worker ticks).
- Auth: email/password + magic link + password recovery. No anonymous
  sign-ups. Google OAuth is available; configure the provider in the
  Supabase Auth settings before first use.
- Tenancy: `organizations`, `organization_members`, `user_roles`. Owner
  is auto-assigned during onboarding via a SECURITY DEFINER RPC.

## 4. Stripe (BYO account, currently in Test mode)

Required secrets: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`.

Test-mode products and prices are seeded in
`supabase/migrations/*_seed_stripe_test_prices.sql`. The billing UI at
`/app/settings/billing` opens Stripe Checkout; entitlement activation
happens **only** when the verified webhook event arrives at:

```
POST https://<your-domain>/api/public/billing/stripe/webhook
```

### Moving from Test mode → Live mode

1. Create the same product/price catalog (Starter, Professional,
   Business × monthly + yearly) in the Live dashboard.
2. Insert the new `price_...` IDs into `billing_plan_prices` (mirror the
   seed migration; keep `currency = 'usd'`, `status = 'active'`).
3. Replace `STRIPE_SECRET_KEY` with the `sk_live_...` value.
4. Register the same webhook URL under **Live mode → Webhooks**, copy the
   new signing secret into `STRIPE_WEBHOOK_SECRET`.
5. Redeploy. No code changes are required — the provider adapter reads
   the price IDs and secrets from the database and env.

## 5. Email (Resend)

Required secrets: `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`.

- Outbound conversation replies go through Resend with per-thread
  `Message-Id`/`In-Reply-To` headers.
- Inbound email is received at `POST /api/public/email/inbound` and is
  authenticated using a constant-time comparison of the `x-webhook-secret`
  header with `RESEND_WEBHOOK_SECRET`. It accepts a normalized payload; native
  signed Resend events require an adapter.
- Configure your sending domain and DNS (SPF/DKIM) in the Resend
  dashboard before enabling email channels in the app.

## 6. AI configuration

OpsPilot uses the Lovable AI Gateway (`LOVABLE_API_KEY`) — Gemini for
chat/RAG and an embeddings model for the knowledge base. No user-provided
model key is required. To swap providers, replace
`src/lib/ai/gateway.server.ts` and keep the same function surface.

## 7. Webhooks & background workers

- Outbound: `webhook_endpoints` (AES-256-GCM encrypted secrets),
  `webhook_subscriptions`, `webhook_deliveries` with retry + SSRF guard.
- Cron tick endpoints under `/api/public/hooks/*-tick` are protected by
  `WORKER_TICK_BEARER`. Point `pg_cron` (or any external scheduler) at
  them at 1-minute intervals:
  - `/api/public/hooks/webhooks-tick` — retries + dispatch.
  - `/api/public/hooks/automations-tick` — automation runner.

## 8. Deployment

Deployed to Lovable's edge runtime (Cloudflare Workers with
`nodejs_compat`). `bun run build` produces the SSR bundle. The published
site is served from `https://<slug>.lovable.app`; a custom domain can be
attached from Project Settings → Domains.

## 9. Test suite

`bun test` runs the security + regression suite (471 tests
covering RLS, tenancy triggers, API-key scopes, idempotency, rate
limiting, Stripe adapter, portal isolation, auth hardening, and
onboarding).

---

## Transfer checklist (buyer handover)

- [ ] Rotate `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`,
      `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `WORKER_TICK_BEARER`,
      `WEBHOOK_SECRET_ENCRYPTION_KEY`, `WIDGET_SIGNING_MASTER_KEY`.
- [ ] Transfer ownership of the Supabase project (or migrate to a fresh
      project by replaying `supabase/migrations/`).
- [ ] Transfer or reconnect the Stripe account; move to Live mode using
      the steps in section 4.
- [ ] Verify the Resend sending domain is owned by the buyer.
- [ ] Configure Google OAuth credentials under the buyer's Google Cloud
      project.
- [ ] Re-point any custom domain DNS at the new hosting.
- [ ] Run `bun test` and `bun run build` on the transferred repo.

## Security verification

See [the September 2026 review](docs/security-review-2026-09-10.md) for findings,
checks, deployment steps, and remaining limitations. Run `bun run test:db`
(with Docker and Python 3) for a fresh migration replay and actual RLS checks
in a disposable database. The Bun suite uses pure functions, source checks,
and simulated transports; it does not by itself validate a deployed database.
