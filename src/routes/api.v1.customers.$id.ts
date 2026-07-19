import { createFileRoute } from "@tanstack/react-router";
import { withApi } from "@/lib/api-v1/handler.server";
import { apiOk, apiError, apiNotFound } from "@/lib/api-v1/envelope.server";
import { customerRepr } from "@/lib/api-v1/repr";
import { auditApi } from "@/lib/api-v1/audit.server";
import { belongsToOrg } from "@/lib/api-v1/refs.server";
import { rejectUnknownFields, rejectOrgFields } from "@/lib/api-v1/validate";

const ALLOWED_UPDATE = ["name", "email", "phone", "location", "company_id", "notes"] as const;

async function loadCustomer(id: string, orgId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin.from("customers").select("*").eq("id", id).maybeSingle();
  if (!data) return null;
  if ((data as any).organization_id !== orgId) return null; // 404 for cross-org
  return data;
}

export const Route = createFileRoute("/api/v1/customers/$id")({
  server: {
    handlers: {
      GET: withApi({
        scope: "customers:read", bucket: "read", endpoint: "GET /customers/:id", method: "GET",
      }, async (ctx) => {
        const row = await loadCustomer(ctx.params.id, ctx.auth.organizationId);
        if (!row) return apiNotFound();
        return apiOk(customerRepr(row));
      }),

      PATCH: withApi<Record<string, unknown>>({
        scope: "customers:write", bucket: "write", endpoint: "PATCH /customers/:id", method: "PATCH",
        validate: (b) => {
          const body = (b ?? {}) as Record<string, unknown>;
          rejectOrgFields(body);
          rejectUnknownFields(body, ALLOWED_UPDATE as unknown as string[]);
          return body;
        },
      }, async (ctx) => {
        const row = await loadCustomer(ctx.params.id, ctx.auth.organizationId);
        if (!row) return apiNotFound();
        const body = ctx.body;
        if (body.company_id != null && !(await belongsToOrg("companies", body.company_id as string, ctx.auth))) {
          return apiError(400, "invalid_request", "company_id does not belong to your organization");
        }
        const patch: Record<string, unknown> = {};
        if ("name" in body) patch.full_name = body.name;
        for (const k of ["email", "phone", "location", "notes", "company_id"]) {
          if (k in body) patch[k] = body[k];
        }
        if (typeof patch.email === "string") patch.email = patch.email.trim().toLowerCase();
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data, error } = await supabaseAdmin.from("customers").update(patch as any)
          .eq("id", ctx.params.id).eq("organization_id", ctx.auth.organizationId)
          .select("*").maybeSingle();
        if (error || !data) return apiError(500, "internal_error", "Failed to update customer");
        void auditApi({ auth: ctx.auth, action: "api.customer.updated", entityType: "customer", entityId: (data as any).id, metadata: { fields: Object.keys(patch) } });
        return apiOk(customerRepr(data));
      }),
    },
  },
});
