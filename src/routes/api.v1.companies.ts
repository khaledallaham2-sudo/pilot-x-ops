import { createFileRoute } from "@tanstack/react-router";
import { withApi } from "@/lib/api-v1/handler.server";
import { apiList, apiOk, apiError } from "@/lib/api-v1/envelope.server";
import { companyRepr } from "@/lib/api-v1/repr";
import { auditApi } from "@/lib/api-v1/audit.server";
import { clampLimit, decodeCursor, encodeCursor } from "@/lib/api-v1/cursor";
import { rejectOrgFields, rejectUnknownFields } from "@/lib/api-v1/validate";
import { escapePostgrestContainsValue } from "@/lib/postgrest-escape";

const ALLOWED = ["name", "domain", "industry", "size", "website", "notes"] as const;

export const Route = createFileRoute("/api/v1/companies")({
  server: {
    handlers: {
      GET: withApi({ scope: "companies:read", bucket: "read", endpoint: "GET /companies", method: "GET" }, async (ctx) => {
        const limit = clampLimit(ctx.url.searchParams.get("limit"));
        const cursor = decodeCursor(ctx.url.searchParams.get("cursor"));
        const search = (ctx.url.searchParams.get("search") ?? "").trim().slice(0, 200);
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        let q = supabaseAdmin.from("companies").select("*")
          .eq("organization_id", ctx.auth.organizationId)
          .order("created_at", { ascending: false }).order("id", { ascending: false })
          .limit(limit + 1);
        if (cursor) q = q.or(`created_at.lt.${cursor.t},and(created_at.eq.${cursor.t},id.lt.${cursor.i})`);
        if (search) { const s = escapePostgrestContainsValue(search); q = q.or(`name.ilike.${s},domain.ilike.${s}`); }
        const { data, error } = await q;
        if (error) return apiError(500, "internal_error", "Failed to list companies");
        const rows = (data ?? []) as any[];
        const hasMore = rows.length > limit;
        const page = rows.slice(0, limit);
        const last = page.at(-1);
        return apiList(page.map(companyRepr), {
          limit, has_more: hasMore,
          next_cursor: hasMore && last ? encodeCursor({ t: last.created_at, i: last.id }) : null,
        });
      }),
      POST: withApi<Record<string, unknown>>({
        scope: "companies:write", bucket: "write", endpoint: "POST /companies", method: "POST", idempotent: true,
        validate: (b) => {
          const body = (b ?? {}) as Record<string, unknown>;
          rejectOrgFields(body);
          rejectUnknownFields(body, ALLOWED as unknown as string[]);
          if (typeof body.name !== "string" || body.name.trim().length === 0 || body.name.length > 200) {
            const e = new Error("`name` is required") as any; e.status = 400; e.code = "validation_failed"; throw e;
          }
          return body;
        },
      }, async (ctx) => {
        const b = ctx.body;
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data, error } = await supabaseAdmin.from("companies").insert({
          organization_id: ctx.auth.organizationId,
          name: b.name,
          domain: b.domain ?? null,
          industry: b.industry ?? null,
          size: b.size ?? null,
          website: b.website ?? null,
          notes: b.notes ?? null,
        } as any).select("*").maybeSingle();
        if (error || !data) return apiError(500, "internal_error", "Failed to create company");
        void auditApi({ auth: ctx.auth, action: "api.company.created", entityType: "company", entityId: (data as any).id });
        return apiOk(companyRepr(data), { status: 201 });
      }),
    },
  },
});
