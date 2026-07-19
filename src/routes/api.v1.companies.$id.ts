import { createFileRoute } from "@tanstack/react-router";
import { withApi } from "@/lib/api-v1/handler.server";
import { apiOk, apiError, apiNotFound } from "@/lib/api-v1/envelope.server";
import { companyRepr } from "@/lib/api-v1/repr";
import { auditApi } from "@/lib/api-v1/audit.server";
import { rejectOrgFields, rejectUnknownFields } from "@/lib/api-v1/validate";

const ALLOWED = ["name", "domain", "industry", "size", "website", "notes"] as const;

async function load(id: string, orgId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin.from("companies").select("*").eq("id", id).maybeSingle();
  if (!data || (data as any).organization_id !== orgId) return null;
  return data;
}

export const Route = createFileRoute("/api/v1/companies/$id")({
  server: {
    handlers: {
      GET: withApi({ scope: "companies:read", bucket: "read", endpoint: "GET /companies/:id", method: "GET" }, async (ctx) => {
        const row = await load(ctx.params.id, ctx.auth.organizationId);
        if (!row) return apiNotFound();
        return apiOk(companyRepr(row));
      }),
      PATCH: withApi<Record<string, unknown>>({
        scope: "companies:write", bucket: "write", endpoint: "PATCH /companies/:id", method: "PATCH",
        validate: (b) => {
          const body = (b ?? {}) as Record<string, unknown>;
          rejectOrgFields(body);
          rejectUnknownFields(body, ALLOWED as unknown as string[]);
          return body;
        },
      }, async (ctx) => {
        const row = await load(ctx.params.id, ctx.auth.organizationId);
        if (!row) return apiNotFound();
        const patch: Record<string, unknown> = { ...ctx.body };
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data, error } = await supabaseAdmin.from("companies").update(patch as any)
          .eq("id", ctx.params.id).eq("organization_id", ctx.auth.organizationId)
          .select("*").maybeSingle();
        if (error || !data) return apiError(500, "internal_error", "Failed to update company");
        void auditApi({ auth: ctx.auth, action: "api.company.updated", entityType: "company", entityId: (data as any).id, metadata: { fields: Object.keys(patch) } });
        return apiOk(companyRepr(data));
      }),
    },
  },
});
