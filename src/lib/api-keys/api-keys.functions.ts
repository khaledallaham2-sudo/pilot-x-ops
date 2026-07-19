// Client-safe module. Handler bodies run server-side.
// CRUD for organization API keys; gated to owner/admin/manager.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { normalizeScopes, type ApiScope } from "./scopes";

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

function validName(name: unknown): string {
  if (typeof name !== "string") throw new Error("name required");
  const t = name.trim();
  if (t.length < 1 || t.length > 80) throw new Error("name must be 1–80 characters");
  return t;
}

function validExpiresAt(raw: unknown): string | null {
  if (raw == null || raw === "") return null;
  if (typeof raw !== "string") throw new Error("expires_at must be an ISO date string");
  const t = Date.parse(raw);
  if (Number.isNaN(t)) throw new Error("expires_at is not a valid date");
  if (t <= Date.now()) throw new Error("expires_at must be in the future");
  if (t > Date.now() + 5 * 365 * 24 * 3600 * 1000) throw new Error("expires_at too far in the future");
  return new Date(t).toISOString();
}

// ---- List ------------------------------------------------------------------

export const listApiKeys = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { organization_id: string }) => {
    if (!d?.organization_id) throw new Error("organization_id required");
    return d;
  })
  .handler(async ({ data, context }) => {
    await requireManager(context, data.organization_id);
    const { data: rows, error } = await context.supabase
      .from("api_keys")
      .select(
        "id, name, key_prefix, key_hint, scopes, status, created_at, updated_at, last_used_at, expires_at, revoked_at, created_by",
      )
      .eq("organization_id", data.organization_id)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return { keys: rows ?? [] };
  });

// ---- Create ----------------------------------------------------------------

export const createApiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { organization_id: string; name: string; scopes: string[]; expires_at?: string | null }) => {
    if (!d?.organization_id) throw new Error("organization_id required");
    const name = validName(d.name);
    const scopes = normalizeScopes(d.scopes);
    if (scopes.length === 0) throw new Error("At least one scope is required");
    const expires_at = validExpiresAt(d.expires_at);
    return { organization_id: d.organization_id, name, scopes, expires_at };
  })
  .handler(async ({ data, context }) => {
    await requireManager(context, data.organization_id);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { generateKey } = await import("./api-keys.server");

    const gen = generateKey();

    const { data: row, error } = await supabaseAdmin
      .from("api_keys")
      .insert({
        organization_id: data.organization_id,
        name: data.name,
        key_prefix: gen.prefix,
        key_hint: gen.keyHint,
        scopes: data.scopes,
        expires_at: data.expires_at,
        created_by: context.userId,
      })
      .select("id, name, key_prefix, key_hint, scopes, status, created_at, expires_at")
      .single();
    if (error) throw new Error(error.message);

    const { error: credErr } = await supabaseAdmin.from("api_key_credentials").insert({
      api_key_id: row.id,
      key_hash: gen.keyHash,
      key_version: 1,
    });
    if (credErr) {
      // Roll back the metadata row: an api_keys row without credentials is unusable.
      await supabaseAdmin.from("api_keys").delete().eq("id", row.id);
      throw new Error(credErr.message);
    }

    await supabaseAdmin.from("audit_logs").insert({
      organization_id: data.organization_id,
      actor_user_id: context.userId,
      action: "api_key.created",
      entity_type: "api_key",
      entity_id: row.id,
      metadata: { name: row.name, prefix: row.key_prefix, scopes: row.scopes },
    });

    // Full key is returned exactly once; UI must display it in a
    // one-time reveal modal.
    return { key: row, full_key: gen.fullKey };
  });

// ---- Update (rename / edit scopes / edit expiry) ---------------------------

export const updateApiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    organization_id: string;
    id: string;
    name?: string;
    scopes?: string[];
    expires_at?: string | null;
  }) => {
    if (!d?.organization_id || !d?.id) throw new Error("organization_id and id required");
    const patch: { name?: string; scopes?: ApiScope[]; expires_at?: string | null } = {};
    if (d.name !== undefined) patch.name = validName(d.name);
    if (d.scopes !== undefined) {
      const s = normalizeScopes(d.scopes);
      if (s.length === 0) throw new Error("At least one scope is required");
      patch.scopes = s;
    }
    if (d.expires_at !== undefined) patch.expires_at = validExpiresAt(d.expires_at);
    if (Object.keys(patch).length === 0) throw new Error("No fields to update");
    return { organization_id: d.organization_id, id: d.id, patch };
  })
  .handler(async ({ data, context }) => {
    await requireManager(context, data.organization_id);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row, error } = await supabaseAdmin
      .from("api_keys")
      .update(data.patch)
      .eq("id", data.id)
      .eq("organization_id", data.organization_id)
      .select("id, name, scopes, expires_at")
      .single();
    if (error) throw new Error(error.message);
    return { key: row };
  });

// ---- Revoke ----------------------------------------------------------------

export const revokeApiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { organization_id: string; id: string }) => {
    if (!d?.organization_id || !d?.id) throw new Error("organization_id and id required");
    return d;
  })
  .handler(async ({ data, context }) => {
    await requireManager(context, data.organization_id);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row, error } = await supabaseAdmin
      .from("api_keys")
      .update({
        status: "revoked",
        revoked_at: new Date().toISOString(),
        revoked_by: context.userId,
      })
      .eq("id", data.id)
      .eq("organization_id", data.organization_id)
      .in("status", ["active"])
      .select("id, name, key_prefix")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) return { ok: true, already_revoked: true };

    // Deleting credential material means even a leaked pepper cannot revive
    // a revoked key.
    await supabaseAdmin.from("api_key_credentials").delete().eq("api_key_id", row.id);

    await supabaseAdmin.from("audit_logs").insert({
      organization_id: data.organization_id,
      actor_user_id: context.userId,
      action: "api_key.revoked",
      entity_type: "api_key",
      entity_id: row.id,
      metadata: { name: row.name, prefix: row.key_prefix },
    });

    return { ok: true };
  });
