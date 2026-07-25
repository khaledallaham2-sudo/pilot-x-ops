import { createFileRoute } from "@tanstack/react-router";
import { withApi } from "@/lib/api-v1/handler.server";
import { apiList, apiOk, apiError } from "@/lib/api-v1/envelope.server";
import { customerRepr } from "@/lib/api-v1/repr";
import { auditApi } from "@/lib/api-v1/audit.server";
import { clampLimit, decodeCursor, encodeCursor } from "@/lib/api-v1/cursor";
import { belongsToOrg } from "@/lib/api-v1/refs.server";
import { rejectUnknownFields, rejectOrgFields } from "@/lib/api-v1/validate";
import { escapePostgrestContainsValue } from "@/lib/postgrest-escape";

const ALLOWED_CREATE = ["name", "email", "phone", "location", "company_id", "notes"] as const;

export const Route = createFileRoute("/api/v1/customers")({
  server: {
    handlers: {
      GET: withApi({
        scope: "customers:read", bucket: "read", endpoint: "GET /customers", method: "GET",
      }, async (ctx) => {
        const limit = clampLimit(ctx.url.searchParams.get("limit"));
        const cursor = decodeCursor(ctx.url.searchParams.get("cursor"));
        const search = (ctx.url.searchParams.get("search") ?? "").trim().slice(0, 200);
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        let q = supabaseAdmin.from("customers").select("*")
          .eq("organization_id", ctx.auth.organizationId)
          .order("created_at", { ascending: false }).order("id", { ascending: false })
          .limit(limit + 1);
        if (cursor) q = q.or(`created_at.lt.${cursor.t},and(created_at.eq.${cursor.t},id.lt.${cursor.i})`);
        if (search) { const s = escapePostgrestContainsValue(search); q = q.or(`full_name.ilike.${s},email.ilike.${s}`); }
        const { data, error } = await q;
        if (error) return apiError(500, "internal_error", "Failed to list customers");
        const rows = (data ?? []) as any[];
        const hasMore = rows.length > limit;
        const page = rows.slice(0, limit);
        const last = page.at(-1);
        return apiList(page.map(customerRepr), {
          limit, has_more: hasMore,
          next_cursor: hasMore && last ? encodeCursor({ t: last.created_at, i: last.id }) : null,
        });
      }),

      POST: withApi<Record<string, unknown>>({
        scope: "customers:write", bucket: "write", endpoint: "POST /customers", method: "POST",
        idempotent: true,
        validate: (b) => {
          const body = (b ?? {}) as Record<string, unknown>;
          rejectOrgFields(body);
          rejectUnknownFields(body, ALLOWED_CREATE as unknown as string[]);
          if (typeof body.name !== "string" || body.name.trim().length === 0 || body.name.length > 200) {
            const e = new Error("`name` is required (string, 1-200 chars)") as any;
            e.status = 400; e.code = "validation_failed"; throw e;
          }
          if (body.email != null) {
            if (typeof body.email !== "string" || body.email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) {
              const e = new Error("`email` must be a valid email") as any;
              e.status = 400; e.code = "validation_failed"; throw e;
            }
            body.email = (body.email as string).trim().toLowerCase();
          }
          for (const k of ["phone", "location", "notes"] as const) {
            if (body[k] != null && (typeof body[k] !== "string" || (body[k] as string).length > 1000)) {
              const e = new Error(`\`${k}\` must be a string ≤ 1000 chars`) as any;
              e.status = 400; e.code = "validation_failed"; throw e;
            }
          }
          if (body.company_id != null && (typeof body.company_id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.company_id as string))) {
            const e = new Error("`company_id` must be a UUID") as any;
            e.status = 400; e.code = "validation_failed"; throw e;
          }
          return body;
        },
      }, async (ctx) => {
        const body = ctx.body;
        if (body.company_id && !(await belongsToOrg("companies", body.company_id as string, ctx.auth))) {
          return apiError(400, "invalid_request", "company_id does not belong to your organization");
        }
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data, error } = await supabaseAdmin.from("customers").insert({
          organization_id: ctx.auth.organizationId,
          full_name: body.name,
          email: body.email ?? null,
          phone: body.phone ?? null,
          location: body.location ?? null,
          company_id: body.company_id ?? null,
          notes: body.notes ?? null,
        } as any).select("*").maybeSingle();
        if (error || !data) return apiError(500, "internal_error", "Failed to create customer");
        void auditApi({ auth: ctx.auth, action: "api.customer.created", entityType: "customer", entityId: (data as any).id });
        return apiOk(customerRepr(data), { status: 201 });
      }),
    },
  },
});
