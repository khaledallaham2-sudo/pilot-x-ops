// Server-only. Scans pending events in event_outbox and schedules deliveries,
// then processes claimed deliveries. Safe for concurrent workers via
// SKIP LOCKED claim helpers.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { attemptDelivery, nextAttemptDelaySeconds } from "./webhooks.server";

// Cache secret plaintext per delivery attempt via in-memory map keyed by
// endpoint_id + secret_id. Plaintext is provided by the caller (rotation flow
// stores it in a short-lived server-side cache table? — no: we require the
// secret to be available when attemptDelivery runs, so we keep the raw
// value only in an in-process env-derived KEK-wrapped column).
//
// Design decision: raw secret is NOT stored in Postgres. It is stored
// encrypted at rest in a companion column on webhook_endpoint_secrets using
// a symmetric key derived from WEBHOOK_SECRET_ENCRYPTION_KEY. If the key is
// missing, secret plaintext must be captured at creation and the endpoint
// operates in "manual" mode where deliveries fail until a secret is rotated.
//
// To keep this Stage B tractable and never leak plaintext, we take a
// different approach: store the secret plaintext encrypted with AES-GCM
// using the WEBHOOK_SECRET_ENCRYPTION_KEY env var. See wrapSecret/unwrapSecret.

import { createCipheriv, createDecipheriv, randomBytes, createHash } from "node:crypto";

function getKek(): Buffer {
  const raw = process.env.WEBHOOK_SECRET_ENCRYPTION_KEY;
  if (!raw) throw new Error("WEBHOOK_SECRET_ENCRYPTION_KEY not set");
  // Derive 32-byte key from arbitrary length secret.
  return createHash("sha256").update(raw).digest();
}

export function wrapSecret(plaintext: string): string {
  const key = getKek();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${tag.toString("base64")}:${enc.toString("base64")}`;
}

export function unwrapSecret(wrapped: string): string {
  const [v, ivB64, tagB64, encB64] = wrapped.split(":");
  if (v !== "v1") throw new Error("unsupported ciphertext version");
  const key = getKek();
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  const dec = Buffer.concat([
    decipher.update(Buffer.from(encB64, "base64")),
    decipher.final(),
  ]);
  return dec.toString("utf8");
}

// ---- Fanout: outbox → deliveries ------------------------------------------

/**
 * Claim a batch of outbox events, insert matching deliveries (idempotent per
 * event+endpoint), then mark events processed. Safe to run concurrently:
 * event_outbox_claim uses SKIP LOCKED.
 */
export async function fanoutOutboxBatch(limit = 25): Promise<{
  claimed: number;
  deliveries_scheduled: number;
  events_processed: number;
  events_failed: number;
}> {
  const admin = supabaseAdmin;
  const { data: events, error } = await admin.rpc("event_outbox_claim", { _limit: limit });
  if (error) throw error;
  const list = (events ?? []) as Array<{
    id: string;
    organization_id: string;
    event_type: string;
    entity_type: string;
    entity_id: string | null;
    payload: unknown;
  }>;

  let scheduled = 0;
  let processed = 0;
  let failed = 0;

  for (const ev of list) {
    try {
      // Find active subscriptions for this org + event type where the endpoint
      // is not disabled/paused.
      const { data: subs, error: subErr } = await admin
        .from("webhook_subscriptions")
        .select("endpoint_id, webhook_endpoints!inner(id, status, organization_id)")
        .eq("organization_id", ev.organization_id)
        .eq("event_type", ev.event_type);
      if (subErr) throw subErr;

      const targets = (subs ?? []).filter(
        (s: any) => s.webhook_endpoints?.status === "active",
      );

      for (const t of targets) {
        const endpointId = (t as any).endpoint_id as string;
        const { error: insErr } = await admin.from("webhook_deliveries").insert({
          organization_id: ev.organization_id,
          endpoint_id: endpointId,
          event_id: ev.id,
          event_type: ev.event_type,
          payload: {
            entity_type: ev.entity_type,
            entity_id: ev.entity_id,
            data: ev.payload,
          } as any,
          dedupe_key: ev.id, // one delivery per (endpoint, event)
          status: "pending",
          next_attempt_at: new Date().toISOString(),
        });
        if (insErr && !/duplicate key/i.test(insErr.message)) throw insErr;
        if (!insErr) scheduled++;
      }

      await admin
        .from("event_outbox")
        .update({ status: "processed", processed_at: new Date().toISOString() })
        .eq("id", ev.id);
      processed++;
    } catch (e: unknown) {
      failed++;
      const msg = e instanceof Error ? e.message : "fanout error";
      await admin
        .from("event_outbox")
        .update({
          status: "failed",
          last_error: msg.slice(0, 500),
          next_attempt_at: new Date(Date.now() + 60_000).toISOString(),
        })
        .eq("id", ev.id);
    }
  }

  return {
    claimed: list.length,
    deliveries_scheduled: scheduled,
    events_processed: processed,
    events_failed: failed,
  };
}

// ---- Worker: process due deliveries ---------------------------------------

export async function processDeliveryBatch(limit = 25): Promise<{
  claimed: number;
  succeeded: number;
  failed: number;
  dead: number;
}> {
  const admin = supabaseAdmin;
  const { data: rows, error } = await admin.rpc("webhook_deliveries_claim", { _limit: limit });
  if (error) throw error;
  const claimed = (rows ?? []) as Array<any>;

  // Per-endpoint fairness: process at most PER_ENDPOINT_CAP deliveries per
  // endpoint per tick, so a single busy endpoint can't starve others.
  // Excess claims are released back to 'pending' immediately.
  const PER_ENDPOINT_CAP = 10;
  const perEp = new Map<string, number>();
  const deliveries: Array<any> = [];
  const released: string[] = [];
  for (const d of claimed) {
    const n = (perEp.get(d.endpoint_id) ?? 0) + 1;
    perEp.set(d.endpoint_id, n);
    if (n <= PER_ENDPOINT_CAP) deliveries.push(d);
    else released.push(d.id);
  }
  if (released.length) {
    await admin
      .from("webhook_deliveries")
      .update({ status: "pending", claim_expires_at: null })
      .in("id", released);
  }

  let succeeded = 0;
  let failed = 0;
  let dead = 0;

  for (const d of deliveries) {
    // Load endpoint + active secret.
    const { data: endpoint } = await admin
      .from("webhook_endpoints")
      .select("id, url, status, organization_id")
      .eq("id", d.endpoint_id)
      .maybeSingle();

    if (!endpoint || endpoint.status !== "active") {
      await admin
        .from("webhook_deliveries")
        .update({
          status: "dead",
          last_error: endpoint ? `endpoint ${endpoint.status}` : "endpoint missing",
        })
        .eq("id", d.id);
      dead++;
      continue;
    }

    // Any wrapped-secret record on the endpoint that is currently valid.
    // Prefer active. If none, mark failed.
    const wrapped = await loadActiveWrappedSecret(endpoint.id);
    if (!wrapped) {
      await scheduleFailure(admin, d, "no active signing secret");
      failed++;
      continue;
    }

    let secretPlain: string;
    try {
      secretPlain = unwrapSecret(wrapped);
    } catch {
      await scheduleFailure(admin, d, "secret decryption failed");
      failed++;
      continue;
    }

    const outcome = await attemptDelivery({
      url: endpoint.url,
      secret: secretPlain,
      deliveryId: d.id,
      eventType: d.event_type,
      eventId: d.event_id,
      organizationId: endpoint.organization_id,
      attempt: d.attempt_count,
      payload: d.payload,
      isTest: d.is_test,
    });

    if (outcome.success) {
      await admin
        .from("webhook_deliveries")
        .update({
          status: "succeeded",
          last_http_status: outcome.http_status,
          last_response_excerpt: outcome.excerpt,
          last_duration_ms: outcome.duration_ms,
          last_error: null,
          claim_expires_at: null,
          delivered_at: new Date().toISOString(),
        })
        .eq("id", d.id);
      await admin.rpc("webhook_endpoint_record_result", {
        _endpoint: endpoint.id,
        _success: true,
      });
      // Billing usage (Stage F). Policy: one billable event per SUCCESSFUL
      // delivery. Retries do NOT increment usage because the idempotency key
      // is the delivery id — the append-only unique index absorbs replays.
      try {
        const { recordUsage } = await import("@/lib/billing/usage.server");
        await recordUsage({
          orgId: endpoint.organization_id,
          metric: "webhook_deliveries",
          quantity: 1,
          sourceType: "webhook_delivery",
          sourceId: d.id,
          idempotencyKey: `whd:${d.id}`,
          metadata: { endpoint_id: endpoint.id, event_type: d.event_type },
        });
      } catch (err) {
        console.error("[billing.usage] webhook metering failed", (err as Error).message);
      }
      succeeded++;
    } else {
      // Permanent 4xx (non-retryable) → mark dead immediately regardless of
      // remaining attempts, so we don't hammer a badly-configured endpoint.
      const isTerminal = !outcome.retryable || d.attempt_count >= d.max_attempts;
      const nextAt = isTerminal
        ? null
        : new Date(
            Date.now() +
              nextAttemptDelaySeconds(d.attempt_count, outcome.retry_after_seconds) * 1000,
          ).toISOString();
      await admin
        .from("webhook_deliveries")
        .update({
          status: isTerminal ? "dead" : "failed",
          last_http_status: outcome.http_status,
          last_response_excerpt: outcome.excerpt,
          last_duration_ms: outcome.duration_ms,
          last_error: outcome.error,
          claim_expires_at: null,
          ...(nextAt ? { next_attempt_at: nextAt } : {}),
        })
        .eq("id", d.id);
      await admin.rpc("webhook_endpoint_record_result", {
        _endpoint: endpoint.id,
        _success: false,
        _error: outcome.error ?? undefined,
      });
      if (isTerminal) dead++;
      else failed++;
    }
  }

  return { claimed: deliveries.length, succeeded, failed, dead };
}

async function scheduleFailure(admin: any, d: any, err: string) {
  const isTerminal = d.attempt_count >= d.max_attempts;
  const nextAt = isTerminal
    ? null
    : new Date(Date.now() + nextAttemptDelaySeconds(d.attempt_count) * 1000).toISOString();
  await admin
    .from("webhook_deliveries")
    .update({
      status: isTerminal ? "dead" : "failed",
      last_error: err,
      ...(nextAt ? { next_attempt_at: nextAt } : {}),
    })
    .eq("id", d.id);
}

// ---- Secret storage --------------------------------------------------------
// Encrypted plaintext is stored inside the wrapped_secret column added below.

async function loadActiveWrappedSecret(endpointId: string): Promise<string | null> {
  const admin = supabaseAdmin;
  const { data } = await admin
    .from("webhook_endpoint_secrets")
    .select("wrapped_secret, is_active, expires_at")
    .eq("endpoint_id", endpointId)
    .order("created_at", { ascending: false })
    .limit(5);
  const row = (data ?? []).find(
    (r: any) => r.is_active && !r.expires_at,
  ) as { wrapped_secret: string | null } | undefined;
  return row?.wrapped_secret ?? null;
}
