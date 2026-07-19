// Server-only. Pure authorization + orchestration helpers for the API-key
// admin surface. Kept separate from `api-keys.functions.ts` so tests can
// drive them without booting createServerFn / the TanStack runtime.

import { normalizeScopes, isRestrictedScope, type ApiScope } from "./scopes";

export type OrgRole = "owner" | "admin" | "manager" | "agent" | "viewer";

// Roles permitted to touch API-key admin surface at all.
export const API_KEY_ADMIN_ROLES: readonly OrgRole[] = ["owner", "admin", "manager"];

// Roles permitted to grant restricted / sensitive scopes.
export const RESTRICTED_SCOPE_GRANT_ROLES: readonly OrgRole[] = ["owner", "admin"];

export function isAdminRole(role: OrgRole | string | null | undefined): role is OrgRole {
  return typeof role === "string" && (API_KEY_ADMIN_ROLES as readonly string[]).includes(role);
}

export function canGrantRestrictedScope(role: OrgRole | string | null | undefined): boolean {
  return typeof role === "string" && (RESTRICTED_SCOPE_GRANT_ROLES as readonly string[]).includes(role);
}

export interface AuthorizeCreateInput {
  actorRole: OrgRole | string | null | undefined;
  scopes: unknown;
}

export interface AuthorizeCreateResult {
  scopes: ApiScope[];
}

/**
 * Authorize a create-key request:
 *   - actor role must be owner / admin / manager
 *   - at least one valid scope
 *   - if any requested scope is RESTRICTED, actor must be owner / admin
 * Returns the normalized scope set on success; throws otherwise.
 */
export function authorizeCreate(input: AuthorizeCreateInput): AuthorizeCreateResult {
  if (!isAdminRole(input.actorRole)) {
    throw insufficientRole("create API keys");
  }
  const scopes = normalizeScopes(input.scopes);
  if (scopes.length === 0) throw new Error("At least one scope is required");
  const restrictedRequested = scopes.filter((s) => isRestrictedScope(s));
  if (restrictedRequested.length > 0 && !canGrantRestrictedScope(input.actorRole)) {
    throw Object.assign(
      new Error(
        `Only owner or admin can grant the following scopes: ${restrictedRequested.join(", ")}`,
      ),
      { code: "restricted_scope", restricted: restrictedRequested },
    );
  }
  return { scopes };
}

/**
 * Update policy: scopes are IMMUTABLE. Rotating scopes requires creating a
 * new key and revoking the old one — this is the safer product behavior
 * because it prevents a manager from silently upgrading a low-privilege key
 * into a sensitive one, and it forces the operator to redistribute the new
 * value through their normal secret-management workflow.
 *
 * Updatable fields: `name`, `expires_at` only. Never `organization_id`,
 * `created_by`, `key_prefix`, `key_hint`, `status`, `revoked_at`, or the
 * paired credential row — attempting to change any of those is a mass-
 * assignment attempt.
 */
export const UPDATABLE_FIELDS = ["name", "expires_at"] as const;
export type UpdatableField = (typeof UPDATABLE_FIELDS)[number];

export const FORBIDDEN_UPDATE_FIELDS = [
  "id",
  "organization_id",
  "created_by",
  "key_prefix",
  "key_hint",
  "key_hash",
  "key_version",
  "scopes",
  "status",
  "revoked_at",
  "revoked_by",
  "last_used_at",
] as const;

export function authorizeUpdate(
  actorRole: OrgRole | string | null | undefined,
  patch: Record<string, unknown>,
): { name?: string; expires_at?: string | null } {
  if (!isAdminRole(actorRole)) throw insufficientRole("update API keys");
  const out: { name?: string; expires_at?: string | null } = {};
  for (const [k, v] of Object.entries(patch ?? {})) {
    if (!(UPDATABLE_FIELDS as readonly string[]).includes(k)) {
      throw Object.assign(new Error(`Field '${k}' cannot be updated after key creation`), {
        code: "immutable_field",
        field: k,
      });
    }
    if (k === "name") {
      if (typeof v !== "string" || v.trim().length === 0 || v.trim().length > 80) {
        throw new Error("name must be 1–80 characters");
      }
      out.name = v.trim();
    } else if (k === "expires_at") {
      out.expires_at = validExpiresAtInternal(v);
    }
  }
  if (Object.keys(out).length === 0) throw new Error("No fields to update");
  return out;
}

export function authorizeRevoke(actorRole: OrgRole | string | null | undefined): void {
  if (!isAdminRole(actorRole)) throw insufficientRole("revoke API keys");
}

export function validExpiresAt(raw: unknown, now: () => number = Date.now): string | null {
  return validExpiresAtInternal(raw, now);
}

function validExpiresAtInternal(raw: unknown, now: () => number = Date.now): string | null {
  if (raw == null || raw === "") return null;
  if (typeof raw !== "string") throw new Error("expires_at must be an ISO date string");
  const t = Date.parse(raw);
  if (Number.isNaN(t)) throw new Error("expires_at is not a valid date");
  if (t <= now()) throw new Error("expires_at must be in the future");
  if (t > now() + 5 * 365 * 24 * 3600 * 1000) throw new Error("expires_at too far in the future");
  return new Date(t).toISOString();
}

function insufficientRole(action: string): Error {
  return Object.assign(new Error(`Insufficient role to ${action} — owner or admin required`), {
    code: "insufficient_role",
  });
}

/** Sanitize an audit-log metadata bag: never persist secret material. */
export function sanitizeAuditMetadata(meta: Record<string, unknown>): Record<string, unknown> {
  const banned = new Set([
    "full_key", "fullKey", "secret", "key_hash", "keyHash", "key_version",
    "pepper", "api_key_pepper", "API_KEY_PEPPER", "raw", "plaintext",
  ]);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (banned.has(k)) continue;
    out[k] = v;
  }
  return out;
}
