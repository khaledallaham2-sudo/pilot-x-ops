// Client-safe module. Handler bodies run server-side. All webhook
// management operations for the authenticated user.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function requireManager(ctx: { supabase: any; userId: string }, orgId: string) {
  const { data, error } = await ctx.supabase
    .from("organization_members")
    .select("role, status")
    .eq("organization_id", orgId)
    .eq("user_id", ctx.userId)
    .eq("status", "active")
    .maybeSingle();
  if (error || !data) throw new Error("Not a member of organization");
  const role = data.role as string;
  if (!["owner", "admin", "manager"].includes(role)) {
    throw new Error("Insufficient role — manager, admin, or owner required");
  }
  return role;
}

async function normalizeUrl(url: string): Promise<string> {
  const { validateWebhookUrl } = await import("./url-guard.server");
  // Production posture: HTTPS-only. HTTP is allowed only in non-production
  // environments so developers can point at ngrok/http tunnels locally.
  const allowHttp = (process.env.NODE_ENV ?? "").toLowerCase() !== "production";
  return validateWebhookUrl(url, { allowHttp });
}

// ---- List endpoints --------------------------------------------------------

export const listWebhookEndpoints = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { organization_id: string }) => {
    if (!d?.organization_id) throw new Error("organization_id required");
    return d;
  })
  .handler(async ({ data, context }) => {
    const { data: eps, error } = await context.supabase
      .from("webhook_endpoints")
      .select(
        "id, name, description, url, status, health_state, consecutive_failures, last_success_at, last_failure_at, last_error, created_at",
      )
      .eq("organization_id", data.organization_id)
      .order("created_at", { ascending: false });
    if (error) throw error;

    const ids = (eps ?? []).map((e: any) => e.id);
    let subs: any[] = [];
    let secretMeta: any[] = [];
    if (ids.length) {
      const [{ data: s }, { data: sec }] = await Promise.all([
        context.supabase
          .from("webhook_subscriptions")
          .select("id, endpoint_id, event_type")
          .in("endpoint_id", ids),
        context.supabase
          .from("webhook_endpoint_secrets")
          .select("id, endpoint_id, last4, is_active, created_at, rotated_at, expires_at")
          .in("endpoint_id", ids),
      ]);
      subs = s ?? [];
      secretMeta = sec ?? [];
    }
    return { endpoints: eps ?? [], subscriptions: subs, secrets: secretMeta };
  });

// ---- Create endpoint (returns raw signing secret ONCE) --------------------

export const createWebhookEndpoint = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      organization_id: string;
      name: string;
      url: string;
      description?: string;
      event_types: string[];
    }) => {
      if (!d?.organization_id) throw new Error("organization_id required");
      if (!d.name || d.name.length > 120) throw new Error("name required (<=120)");
      if (!d.url) throw new Error("url required");
      if (!Array.isArray(d.event_types) || d.event_types.length === 0)
        throw new Error("at least one event_type required");
      if (d.event_types.length > 50) throw new Error("too many event types");
      return d;
    },
  )
  .handler(async ({ data, context }) => {
    await requireManager(context, data.organization_id);
    const url = await normalizeUrl(data.url);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { mintWebhookSecret, hashSecret, last4 } = await import("./webhooks.server");
    const { wrapSecret } = await import("./dispatcher.server");

    const { data: ep, error: epErr } = await supabaseAdmin
      .from("webhook_endpoints")
      .insert({
        organization_id: data.organization_id,
        name: data.name,
        description: data.description ?? null,
        url,
        created_by: context.userId,
      } as any)
      .select("id")
      .single();
    if (epErr) throw epErr;

    // Mint + store first signing secret.
    const secret = mintWebhookSecret();
    const { error: secErr } = await supabaseAdmin.from("webhook_endpoint_secrets").insert({
      endpoint_id: ep.id,
      organization_id: data.organization_id,
      secret_hash: hashSecret(secret),
      last4: last4(secret),
      wrapped_secret: wrapSecret(secret),
      is_active: true,
    } as any);
    if (secErr) {
      await supabaseAdmin.from("webhook_endpoints").delete().eq("id", ep.id);
      throw secErr;
    }

    // Insert subscriptions.
    const rows = data.event_types.map((t) => ({
      endpoint_id: ep.id,
      organization_id: data.organization_id,
      event_type: t,
    }));
    const { error: subErr } = await supabaseAdmin.from("webhook_subscriptions").insert(rows as any);
    if (subErr) throw subErr;

    return { endpoint_id: ep.id as string, secret };
  });

// ---- Update endpoint (name, url, description, status) --------------------

export const updateWebhookEndpoint = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: {
      organization_id: string;
      endpoint_id: string;
      name?: string;
      url?: string;
      description?: string;
      status?: "active" | "paused" | "disabled";
    }) => {
      if (!d?.organization_id || !d?.endpoint_id) throw new Error("ids required");
      return d;
    },
  )
  .handler(async ({ data, context }) => {
    await requireManager(context, data.organization_id);
    const patch: Record<string, unknown> = {};
    if (data.name !== undefined) patch.name = data.name;
    if (data.description !== undefined) patch.description = data.description;
    if (data.status !== undefined) patch.status = data.status;
    if (data.url !== undefined) patch.url = await normalizeUrl(data.url);
    if (Object.keys(patch).length === 0) return { ok: true };
    const { error } = await context.supabase
      .from("webhook_endpoints")
      .update(patch as any)
      .eq("id", data.endpoint_id)
      .eq("organization_id", data.organization_id);
    if (error) throw error;
    return { ok: true };
  });

// ---- Delete endpoint ------------------------------------------------------

export const deleteWebhookEndpoint = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { organization_id: string; endpoint_id: string }) => {
    if (!d?.organization_id || !d?.endpoint_id) throw new Error("ids required");
    return d;
  })
  .handler(async ({ data, context }) => {
    const role = await requireManager(context, data.organization_id);
    if (!["owner", "admin"].includes(role)) throw new Error("Only owners/admins may delete");
    const { error } = await context.supabase
      .from("webhook_endpoints")
      .delete()
      .eq("id", data.endpoint_id)
      .eq("organization_id", data.organization_id);
    if (error) throw error;
    return { ok: true };
  });

// ---- Rotate signing secret (returns raw ONCE) ----------------------------

export const rotateWebhookSecret = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: { organization_id: string; endpoint_id: string; grace_seconds?: number }) => {
      if (!d?.organization_id || !d?.endpoint_id) throw new Error("ids required");
      return d;
    },
  )
  .handler(async ({ data, context }) => {
    await requireManager(context, data.organization_id);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { mintWebhookSecret, hashSecret, last4 } = await import("./webhooks.server");
    const { wrapSecret } = await import("./dispatcher.server");

    // Verify org+endpoint pair
    const { data: ep } = await supabaseAdmin
      .from("webhook_endpoints")
      .select("id, organization_id")
      .eq("id", data.endpoint_id)
      .eq("organization_id", data.organization_id)
      .maybeSingle();
    if (!ep) throw new Error("endpoint not found");

    // Retire currently active secret with a grace period so callers using
    // signature verification still succeed briefly.
    const grace = Math.min(Math.max(data.grace_seconds ?? 0, 0), 24 * 60 * 60);
    const now = new Date();
    const graceUntil = grace > 0 ? new Date(now.getTime() + grace * 1000).toISOString() : now.toISOString();
    await supabaseAdmin
      .from("webhook_endpoint_secrets")
      .update({ is_active: false, expires_at: graceUntil, rotated_at: now.toISOString() } as any)
      .eq("endpoint_id", data.endpoint_id)
      .eq("is_active", true);

    // Mint new one.
    const secret = mintWebhookSecret();
    const { error } = await supabaseAdmin.from("webhook_endpoint_secrets").insert({
      endpoint_id: data.endpoint_id,
      organization_id: data.organization_id,
      secret_hash: hashSecret(secret),
      last4: last4(secret),
      wrapped_secret: wrapSecret(secret),
      is_active: true,
    } as any);
    if (error) throw error;
    return { secret };
  });

// ---- Subscriptions --------------------------------------------------------

export const setWebhookSubscriptions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: { organization_id: string; endpoint_id: string; event_types: string[] }) => {
      if (!d?.organization_id || !d?.endpoint_id) throw new Error("ids required");
      if (!Array.isArray(d.event_types)) throw new Error("event_types required");
      if (d.event_types.length > 100) throw new Error("too many event types");
      return d;
    },
  )
  .handler(async ({ data, context }) => {
    await requireManager(context, data.organization_id);
    // Reset subscriptions for endpoint.
    await context.supabase
      .from("webhook_subscriptions")
      .delete()
      .eq("endpoint_id", data.endpoint_id)
      .eq("organization_id", data.organization_id);
    if (data.event_types.length === 0) return { ok: true };
    const rows = data.event_types.map((t) => ({
      endpoint_id: data.endpoint_id,
      organization_id: data.organization_id,
      event_type: t,
    }));
    const { error } = await context.supabase.from("webhook_subscriptions").insert(rows as any);
    if (error) throw error;
    return { ok: true };
  });

// ---- Send test event ------------------------------------------------------

export const sendTestWebhook = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { organization_id: string; endpoint_id: string }) => {
    if (!d?.organization_id || !d?.endpoint_id) throw new Error("ids required");
    return d;
  })
  .handler(async ({ data, context }) => {
    await requireManager(context, data.organization_id);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: ep } = await supabaseAdmin
      .from("webhook_endpoints")
      .select("id, organization_id, status")
      .eq("id", data.endpoint_id)
      .eq("organization_id", data.organization_id)
      .maybeSingle();
    if (!ep) throw new Error("endpoint not found");

    const { data: ins, error } = await supabaseAdmin
      .from("webhook_deliveries")
      .insert({
        organization_id: data.organization_id,
        endpoint_id: data.endpoint_id,
        event_type: "webhook.test",
        payload: { test: true, sent_by: context.userId, at: new Date().toISOString() } as any,
        is_test: true,
        max_attempts: 3,
        status: "pending",
        next_attempt_at: new Date().toISOString(),
      } as any)
      .select("id")
      .single();
    if (error) throw error;

    // Kick worker immediately.
    const { processDeliveryBatch } = await import("./dispatcher.server");
    try { await processDeliveryBatch(5); } catch { /* worker errors surface via delivery row */ }
    return { delivery_id: ins.id as string };
  });

// ---- Manual retry ---------------------------------------------------------

export const retryWebhookDelivery = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { organization_id: string; delivery_id: string }) => {
    if (!d?.organization_id || !d?.delivery_id) throw new Error("ids required");
    return d;
  })
  .handler(async ({ data, context }) => {
    await requireManager(context, data.organization_id);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await supabaseAdmin
      .from("webhook_deliveries")
      .select("id, organization_id, attempt_count, max_attempts")
      .eq("id", data.delivery_id)
      .eq("organization_id", data.organization_id)
      .maybeSingle();
    if (!row) throw new Error("delivery not found");
    const { error } = await supabaseAdmin
      .from("webhook_deliveries")
      .update({
        status: "pending",
        next_attempt_at: new Date().toISOString(),
        // Grant a bump if it was already dead.
        max_attempts: Math.max(row.max_attempts, row.attempt_count + 3),
      } as any)
      .eq("id", data.delivery_id);
    if (error) throw error;
    const { processDeliveryBatch } = await import("./dispatcher.server");
    try { await processDeliveryBatch(5); } catch { /* ignore */ }
    return { ok: true };
  });

// ---- List deliveries ------------------------------------------------------

export const listWebhookDeliveries = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: { organization_id: string; endpoint_id?: string; limit?: number }) => {
      if (!d?.organization_id) throw new Error("organization_id required");
      return d;
    },
  )
  .handler(async ({ data, context }) => {
    let q = context.supabase
      .from("webhook_deliveries")
      .select(
        "id, endpoint_id, event_type, status, attempt_count, max_attempts, last_http_status, last_error, last_response_excerpt, last_duration_ms, next_attempt_at, delivered_at, is_test, created_at",
      )
      .eq("organization_id", data.organization_id)
      .order("created_at", { ascending: false })
      .limit(Math.min(Math.max(data.limit ?? 100, 1), 500));
    if (data.endpoint_id) q = q.eq("endpoint_id", data.endpoint_id);
    const { data: rows, error } = await q;
    if (error) throw error;
    return { deliveries: rows ?? [] };
  });
