# Security review — 2026-09-10

Reviewed GitHub `main` at `e68f664`. This is a source review with local runtime and database checks, not a live penetration test or a production-readiness certification.

## Fixed

| Finding | Change |
| --- | --- |
| **High: internal notes disclosed in portal previews.** `last_message_preview` is maintained for the staff inbox and includes notes. | Portal previews now come from the latest non-internal customer/agent/AI message. Internal message counts are omitted. Widget message reads also exclude system messages. |
| **High: viewers could mutate tenant records.** Existing member policies permitted all CRUD operations. | Restrictive INSERT/UPDATE/DELETE policies require an active staff role, including team membership writes. Existing narrower policies still apply. AI server operations also reject viewers. |
| **High: subscription denial and usage lookup failures could permit billable work.** Both numeric and unlimited quotas bypassed denied subscriptions; failed usage reads became zero. | Both enforcement helpers honor denial, paid/trial access expires at its recorded boundary, and unavailable API usage checks return 503 before execution. |
| **High: notification SSRF.** A direct database write could bypass the browser's Slack URL check. | Delivery validates the exact Slack host and services path, rejects redirects, and has a timeout. The shared webhook guard also rejects trailing-dot internal names and the whole IPv6 link-local range. |
| **Medium: widget allowlist and messaging bypasses.** All Lovable previews were trusted, and arbitrary windows could overwrite stored tokens. | Previews require explicit allowlisting. Bootstrap runs on the embedding page, so the browser supplies that page's Origin. Both launchers verify message origin and source. Tokens no longer travel in iframe/polling URLs. |
| **Medium: ineffective resource-abuse controls.** Session creation counted each newly created session separately and never checked its maximum; portal/AI counters failed open. | A stable IP/widget bucket is checked before allocation. Invalid counters deny access; AI failures skip the paid AI call. Cloudflare's client-IP header takes precedence over forwarded input. Required widget identity is collected before allocation. |
| **API correctness and billing:** valid keys could throw on `.catch()` called on a Supabase thenable; expired idempotency records permitted duplicate work; caller-chosen usage keys suppressed charges. | Normalize the RPC thenable, reacquire expired unique claims, reject storage errors, fingerprint concrete request paths, await successful finalization/metering, and give each executed request a distinct usage key. |
| **Fresh installation failure:** the crash-recovery migration preceded the automation queue table. | Defer that function on fresh installs, then restore it in an additive forward migration after table creation. |
| **Dependency advisories.** | Refresh the lockfile within existing dependency ranges and raise the sanitizer minimum to its patched version. The [sanitizer advisory](https://github.com/advisories/GHSA-g8qq-57p8-ggw5) affects SVG animation configurations; this app's email sanitizer already excludes SVG. |

## Validation

- Original suite: **456 passed**; final suite: **471 passed**, including real handler/query construction tests with a fake HTTP transport. The first 14 new runtime tests all fail against the original source and pass with these fixes.
- `bun run typecheck` and `bun run build`: passed.
- `bun audit`: **zero known advisories**; frozen lockfile installation passed.
- `bun run test:db`: **41 migrations** replayed in timestamp order, each in a transaction, against a disposable Supabase PostgreSQL container with no network or published port. Forward migration reapplication, tenant isolation, viewer denial, owner writes, internal table ACLs, and service-role rate counters passed.
- Headless Chromium: cross-origin widget and built-in launcher passed using synthetic session/message responses. Confirmed parent Origin, token headers, token-free URLs, and no page errors. No live messages, AI calls, or billing operations were sent.
- Full lint remains failing: the repository has thousands of existing Prettier and TypeScript lint violations. They were not hidden by weakening the configuration or addressed through a repository-wide reformat.

## Deployment and remaining limits

1. Apply `20260910190000_security_runtime_repairs.sql`, then deploy the application and widget loader together. The historical migration guard supports fresh installs; the forward migration updates existing installations. No migrations or code were deployed during this review.
2. Ensure `API_KEY_PEPPER` and `WIDGET_HMAC_SECRET` are configured. `.env.example` now uses the actual runtime names. Preserve existing secret values to avoid invalidating credentials.
3. Review widget `allowed_domains`: explicitly list each site's production/preview hostname, avoiding shared hosting suffixes such as `lovable.app`. Allowlist enforcement is a browser embedding control, not proof of identity for arbitrary HTTP clients. Self-hosted proxies must overwrite forwarded IP headers.
4. Paid/trial subscriptions need valid period/trial end dates. Missing or expired dates now deny billable access; confirm existing Stripe subscription records before rollout.
5. Arbitrary outbound webhooks still have the repository's documented DNS-rebinding limitation. Private address aliases must also be blocked at the deployment's network boundary.
6. The inbound-email endpoint expects a normalized payload with a shared header secret. Native signed Resend events require an adapter; the old README overstated the existing verification. Stripe/Resend/AI production integration and deployed database configuration were not exercised here.
