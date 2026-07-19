// Client-safe module. Handler bodies run server-side.
// CRUD for organization API keys. All authorization is delegated to
// `./authorize.server` so the same rules are covered by unit tests.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { OrgRole } from "./authorize.server";

async function fetchActorRole(
  ctx: { supabase: any; userId: string },
  orgId: string,
): Promise<OrgRole> {
  const { data, error } = await ctx.supabase
    .from("organization_members")
    .select("role, status")
    .eq("organization_id", orgId)
    .eq("user_id", ctx.userId)
    .eq("status", "active")
    .maybeSingle();
  if (error || !data) throw new Error("Not a member of organization");
  return data.role as OrgRole;
}

// ---- List ------------------------------------------------------------------

export const listApiKeys = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { organization_id: string }) => {
    if (!d?.organization_id) throw new Error("organization_id required");
    return d;
  })
  .handler(async ({ data, context }) => {
    const role = await fetchActorRole(context, data.organization_id);
    const { isAdminRole } = await import("./authorize.server");
    if (!isAdminRole(role)) throw new Error("Insufficient role to list API keys");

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
    if (typeof d.name !== "string" || d.name.trim().length < 1 || d.name.trim().length > 80) {
      throw new Error("name must be 1–80 characters");
    }
    return {
      organization_id: d.organization_id,
      name: d.name.trim(),
      scopes: d.scopes,
      expires_at: d.expires_at ?? null,
    };
  })
  .handler(async ({ data, context }) => {
    const role = await fetchActorRole(context, data.organization_id);
    const { authorizeCreate, validExpiresAt, sanitizeAuditMetadata } = await import(
      "./authorize.server"
    );
    const { scopes } = authorizeCreate({ actorRole: role, scopes: data.scopes });
    const expires_at = validExpiresAt(data.expires_at);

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
        scopes,
        expires_at,
        // created_by is ALWAYS derived from the authenticated dashboard
        // session — never from `data`, which cannot impersonate.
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
      await supabaseAdmin.from("api_keys").delete().eq("id", row.id);
      throw new Error(credErr.message);
    }

    await supabaseAdmin.from("audit_logs").insert({
      organization_id: data.organization_id,
      actor_user_id: context.userId,
      action: "api_key.created",
      entity_type: "api_key",
      entity_id: row.id,
      metadata: sanitizeAuditMetadata({
        name: row.name,
        prefix: row.key_prefix,
        scopes: row.scopes,
        expires_at: row.expires_at,
      }) as any,
    });

    // Full key returned exactly once. UI must display in a one-time reveal.
    return { key: row, full_key: gen.fullKey };
  });

// ---- Update (name / expires_at only — scopes are immutable) ----------------

export const updateApiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    organization_id: string;
    id: string;
    name?: string;
    expires_at?: string | null;
  }) => {
    if (!d?.organization_id || !d?.id) throw new Error("organization_id and id required");
    return d;
  })
  .handler(async ({ data, context }) => {
    const role = await fetchActorRole(context, data.organization_id);
    const { authorizeUpdate, sanitizeAuditMetadata } = await import("./authorize.server");
    const patch: Record<string, unknown> = {};
    if (data.name !== undefined) patch.name = data.name;
    if (data.expires_at !== undefined) patch.expires_at = data.expires_at;
    const clean = authorizeUpdate(role, patch);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row, error } = await supabaseAdmin
      .from("api_keys")
      .update(clean)
      .eq("id", data.id)
      .eq("organization_id", data.organization_id)  // enforce tenant isolation
      .select("id, name, expires_at")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("API key not found");

    await supabaseAdmin.from("audit_logs").insert({
      organization_id: data.organization_id,
      actor_user_id: context.userId,
      action: "api_key.updated",
      entity_type: "api_key",
      entity_id: row.id,
      metadata: sanitizeAuditMetadata({ changed: Object.keys(clean) }) as any,
    });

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
    const role = await fetchActorRole(context, data.organization_id);
    const { authorizeRevoke, sanitizeAuditMetadata } = await import("./authorize.server");
    authorizeRevoke(role);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row, error } = await supabaseAdmin
      .from("api_keys")
      .update({
        status: "revoked",
        revoked_at: new Date().toISOString(),
        revoked_by: context.userId,
      })
      .eq("id", data.id)
      .eq("organization_id", data.organization_id)  // enforce tenant isolation
      .in("status", ["active"])
      .select("id, name, key_prefix")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) return { ok: true, already_revoked: true };

    // Delete credential material so a leaked pepper cannot revive the key.
    await supabaseAdmin.from("api_key_credentials").delete().eq("api_key_id", row.id);

    await supabaseAdmin.from("audit_logs").insert({
      organization_id: data.organization_id,
      actor_user_id: context.userId,
      action: "api_key.revoked",
      entity_type: "api_key",
      entity_id: row.id,
      metadata: sanitizeAuditMetadata({ name: row.name, prefix: row.key_prefix }) as any,
    });

    return { ok: true };
  });
