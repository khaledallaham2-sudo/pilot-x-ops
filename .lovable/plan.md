# OpsPilot Omnichannel — Implementation Plan

Scope is large. I'll ship it in **5 sequenced phases**, each independently useful and typecheck-clean. I will NOT rebuild any working system (Inbox, AI runtime, RAG, CRM, tickets, auth, RLS). All new work extends the existing conversation model.

---

## Key decisions I need you to confirm

### 1. Email provider

Lovable Cloud's built-in Emails handles **outbound only** (transactional). It cannot receive inbound email. For real inbound, I need a third-party provider.

My recommendation: **Resend** for both directions.
- Available as a Lovable connector (no manual API key handling).
- Inbound email → webhook with parsed MIME.
- Outbound with proper `In-Reply-To` / `References` threading.
- Signed webhooks via Svix.
- Attachment handling.

Alternative: **Postmark** (best inbound parsing in the industry, but no Lovable connector — requires manual secret).

Both require the customer to point an MX record at the provider for their support subdomain (e.g. `support.acme.com`). Until DNS is configured, inbound won't work — outbound still will.

**I'll default to Resend unless you say otherwise.**

### 2. Chat widget hosting

The embeddable widget script needs a stable public URL. Two options:
- **A. Serve from the app itself** — `<script src="https://your-app.lovable.app/widget.js">`. Simple, no extra infra. Downside: coupled to app deployment.
- **B. Serve as a static asset from Supabase Storage.** Cleaner separation. More setup.

**I'll default to A** (served from a `/api/public/widget.js` route) unless you prefer B.

### 3. Customer portal auth

Two viable models:
- **A. Magic link** via Lovable Emails (no password, low friction). Portal customers do NOT get a Supabase auth user; instead a scoped portal session token tied to `customers.id`.
- **B. Full Supabase Auth** (email + password, separate `customer_users` role).

**I'll default to A** — magic link — because it matches how customer support portals usually work and avoids polluting the org member auth space.

---

## Phase 1 — Channel foundation (schema + config)

Parts 1, 2, 4, 11, 15, 24, 25, 26, 29.

- Migration: `channel_type` enum (`email`, `live_chat`, `customer_portal`, plus future `whatsapp`/`sms`/`voice`/`api` reserved), `channel_accounts` table (org-scoped, RLS, credentials in encrypted `configuration` jsonb + secret refs — never returned to browser), `email_channel_settings`, `chat_widget_settings`, `business_hours`, `routing_rules`.
- Extend `conversations`: `channel`, `channel_account_id`, `external_thread_id`, `subject`, `page_url`, `referrer`.
- Extend `messages`: `delivery_status` enum, `provider_message_id`, `in_reply_to`, `error_detail`, `html_body_sanitized`.
- Extend `knowledge_articles`: `visibility` (`internal` / `public`), enforce in RLS.
- Real Settings pages (functional, not mock): **Channels**, **Email**, **Chat Widget**, **Business Hours**, **Routing**, **Knowledge visibility toggle**.
- Health indicators driven by real `last_sync_at` / `last_error` / verification state — never green until verified.

## Phase 2 — Email (in + out)

Parts 3, 5, 6, 7, 8, 16, 17, 18, 20, 21, 27.

- Connect **Resend** via `standard_connectors--connect`.
- Outbound: `sendEmailReply` server fn. Sets `Message-Id`, `In-Reply-To`, `References`. Uses org's configured From + signature. Records `queued → sent → delivered/failed/bounced` via Resend event webhook.
- Inbound webhook: `/api/public/email/inbound` — verifies Svix signature, deduplicates on `provider_message_id`, resolves org by recipient address → `channel_account`, normalizes sender email, upserts customer, threads by `In-Reply-To`/`References` → existing conversation or creates new. Sanitizes HTML with `sanitize-html`.
- Triggers AI-First flow if enabled on that channel account (reuses existing runtime).
- Notifications for new conv, human reply needed, escalation, delivery failure.
- Attachments: inbound stored to Supabase Storage (org-scoped bucket, RLS). Outbound attach up to 10MB (Resend limit); larger → clearly marked unavailable.
- Retry UI on failed messages; drafts never lost.

## Phase 3 — Live chat widget + realtime

Parts 9, 10, 12, 13, 14, 28.

- `/api/public/widget.js` — self-contained IIFE bundle (no framework runtime). Renders launcher + panel iframe pointing at `/widget/embed?key=<public_widget_key>`.
- Public widget key ≠ service role. Server validates `Origin` header against `chat_widget_settings.allowed_domains`. CORS locked.
- `chat_visitors` + `visitor_tokens` (opaque, HMAC-signed, scoped to one conversation). Visitor endpoints (`/api/public/chat/*`) accept only that token and check it server-side.
- Supabase Realtime channel per conversation, subscribed by both agent (RLS-gated) and visitor (via a signed broadcast channel proxied through server fn — visitor never gets a Supabase key).
- AI runs via existing runtime on inbound visitor message when channel's `ai_mode = ai_first/automated`; escalations flip mode to `human`.
- Rate limit: per-visitor-token sliding window (10 msg / 30s), max message 4KB, max 5MB attachments.

## Phase 4 — Customer portal (real)

Parts 23, 24 (public knowledge query).

- `/portal/*` public route tree. `/portal/login` → magic link via Lovable Emails.
- `portal_sessions` table with hashed token, `customer_id`, expiry.
- Portal server fns verify token, scope every query to `customer_id`. Zero direct client Supabase access.
- Views: my conversations, my tickets, create ticket, reply, search public knowledge.
- Explicitly filters `is_internal` messages and internal AI metadata out of every response.

## Phase 5 — Analytics, tests, security

Parts 19, 22, 30, 31.

- Inbox channel filter wired to real `channel` column.
- Real channel analytics queries (conv/channel, FRT, resolution, AI resolution rate, escalations). No mock numbers.
- E2E verification of scenarios 1-10 via Playwright headless against localhost.
- Security pass: run `security--run_security_scan`, fix RLS/policy gaps, verify no cross-org bleed on widget, portal, webhooks.

---

## Technical details

- **Secrets:** `RESEND_API_KEY` (via connector), `WIDGET_HMAC_SECRET` (generated), `PORTAL_MAGIC_LINK_SECRET` (generated). Inbound webhook secret from Resend connector configuration.
- **Server code:** all provider calls in `createServerFn` (`src/lib/email/*.functions.ts`, `src/lib/chat/*.functions.ts`) or `src/routes/api/public/*` (webhooks, widget bootstrap).
- **RLS additions:** channel_accounts (owner/admin only for secrets column exclusion), chat_visitors (visitor token check via security-definer fn), portal_sessions (never client-readable), knowledge_articles (public visibility for anon SELECT only when `visibility='public' AND status='published'`).
- **Realtime:** `ALTER PUBLICATION supabase_realtime ADD TABLE messages, conversations`.
- **Sanitization:** `sanitize-html` (allowlist tags, strip scripts, block external images optional).
- **Threading fallback:** Message-Id → subject normalization (`Re:` stripping) + recent-window match, only when headers missing.

---

## Assumptions I'm making unless you object

1. Resend for email, served from app URL for widget, magic link for portal (see decisions above).
2. Support-address setup is per-organization (each org connects its own MX-verified sending domain via Resend).
3. Widget uses an iframe for style isolation — no CSS bleed into host site.
4. Portal is at `/portal/*` on the same app domain (not a separate white-labeled domain — that comes later).
5. Voice/WhatsApp/SMS reserved in enums but NOT implemented; UI shows them as "coming soon", never as connected.

---

## What I need from you

**Confirm or override:**
- Email provider = **Resend** ✅ / Postmark / other?
- Widget hosting = **served from app** ✅ / storage bucket?
- Portal auth = **magic link** ✅ / password?

Reply "go" (or with overrides) and I'll start Phase 1 immediately.
