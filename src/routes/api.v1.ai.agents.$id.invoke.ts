// External AI invocation endpoint. High-cost — strict rate limiting (`ai`
// bucket) plus idempotency plus tight input limits.
import { createFileRoute } from "@tanstack/react-router";
import { withApi } from "@/lib/api-v1/handler.server";
import { apiOk, apiError, apiNotFound } from "@/lib/api-v1/envelope.server";
import { auditApi } from "@/lib/api-v1/audit.server";
import { rejectOrgFields, rejectUnknownFields } from "@/lib/api-v1/validate";

const ALLOWED = ["message", "conversation_id", "history"] as const;
const MAX_MESSAGE = 2048;
const MAX_HISTORY_TURNS = 20;
const MAX_HISTORY_ITEM = 4000;

interface Body {
  message: string;
  conversation_id?: string;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
}

export const Route = createFileRoute("/api/v1/ai/agents/$id/invoke")({
  server: {
    handlers: {
      POST: withApi<Body>({
        scope: "ai:invoke", bucket: "ai", endpoint: "POST /ai/agents/:id/invoke", method: "POST",
        idempotent: true, maxBodyBytes: 32 * 1024,
        validate: (b) => {
          const body = (b ?? {}) as Record<string, unknown>;
          rejectOrgFields(body);
          rejectUnknownFields(body, ALLOWED as unknown as string[]);
          if (typeof body.message !== "string" || body.message.trim().length === 0 || body.message.length > MAX_MESSAGE) {
            const e: any = new Error(`\`message\` is required (1-${MAX_MESSAGE} chars)`); e.status = 400; e.code = "validation_failed"; throw e;
          }
          if (body.history != null) {
            if (!Array.isArray(body.history) || body.history.length > MAX_HISTORY_TURNS) {
              const e: any = new Error(`\`history\` must be an array of ≤ ${MAX_HISTORY_TURNS} items`); e.status = 400; e.code = "validation_failed"; throw e;
            }
            for (const item of body.history as any[]) {
              if (!item || (item.role !== "user" && item.role !== "assistant") ||
                  typeof item.content !== "string" || item.content.length > MAX_HISTORY_ITEM) {
                const e: any = new Error("Invalid history item"); e.status = 400; e.code = "validation_failed"; throw e;
              }
            }
          }
          return body as unknown as Body;
        },
      }, async (ctx) => {
        const agentId = ctx.params.id;
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

        // Agent must exist and belong to the caller's organization.
        const { data: agent } = await supabaseAdmin.from("ai_agents").select("*").eq("id", agentId).maybeSingle();
        if (!agent || (agent as any).organization_id !== ctx.auth.organizationId) return apiNotFound();
        const status = (agent as any).status as string;
        if (status !== "active" && status !== "testing") {
          return apiError(409, "conflict", `Agent status is '${status}'; must be 'active' or 'testing'`);
        }

        // Optional conversation reference must be same-org.
        if (ctx.body.conversation_id) {
          const { data: conv } = await supabaseAdmin.from("conversations").select("organization_id").eq("id", ctx.body.conversation_id).maybeSingle();
          if (!conv || (conv as any).organization_id !== ctx.auth.organizationId) return apiError(400, "invalid_request", "conversation_id does not belong to your organization");
        }

        // Reuse the existing RAG runtime primitives.
        const { chat, embed, estimateCost } = await import("@/lib/ai/gateway.server");
        const query = ctx.body.message;
        let chunks: any[] = [];
        try {
          const emb = await embed(query);
          const { data } = await supabaseAdmin.rpc("match_knowledge_chunks", {
            _org: ctx.auth.organizationId,
            _agent: agentId as unknown as string,
            _embedding: emb as unknown as string,
            _limit: 5,
          });
          chunks = (data ?? []) as any[];
        } catch { chunks = []; }

        const kb = chunks.length
          ? chunks.map((c: any, i: number) => `[Source ${i + 1}]\n${c.content}`).join("\n\n")
          : "(no knowledge available)";
        // NOTE: We deliberately do NOT return the system prompt to the caller.
        const systemPrompt = `You are ${(agent as any).name}, a ${(agent as any).role ?? "customer support"} assistant.
Tone: ${(agent as any).tone ?? "friendly and concise"}.
${(agent as any).custom_instructions ? `Instructions:\n${(agent as any).custom_instructions}\n` : ""}
Company knowledge (use it; do NOT invent policies):
${kb}
Respond with STRICT JSON: {"reply": string, "confidence": number 0..1}`;

        const history = ctx.body.history ?? [];
        const start = Date.now();
        let result;
        try {
          result = await chat({
            model: (agent as any).model,
            json: true, temperature: 0.4,
            messages: [
              { role: "system", content: systemPrompt },
              ...history.map((m) => ({ role: m.role, content: m.content })),
              { role: "user", content: query },
            ],
          });
        } catch (e: any) {
          const msg = String(e?.message ?? "").toLowerCase();
          if (msg.includes("402") || msg.includes("credit")) return apiError(402, "invalid_request", "AI credits exhausted");
          if (msg.includes("429") || msg.includes("rate")) return apiError(429, "rate_limited", "Upstream AI rate limit");
          return apiError(502, "internal_error", "AI provider error");
        }
        const latency = Date.now() - start;

        let parsed: any = null;
        const m = result.text.match(/\{[\s\S]*\}/);
        if (m) { try { parsed = JSON.parse(m[0]); } catch { /* ignore */ } }
        const reply = (parsed?.reply as string) ?? result.text;
        const confidence = typeof parsed?.confidence === "number" ? parsed.confidence : null;

        // Record usage (billable). Insert once — idempotency wrapper prevents
        // replays from double-charging via cached response reuse.
        const inTok = result.input_tokens ?? 0;
        const outTok = result.output_tokens ?? 0;
        const cost = estimateCost(result.model, inTok, outTok);
        const { data: interaction } = await supabaseAdmin.from("ai_interactions").insert({
          organization_id: ctx.auth.organizationId,
          agent_id: agentId, conversation_id: ctx.body.conversation_id ?? null,
          kind: "api_invoke" as any, model: result.model,
          input_summary: query.slice(0, 300), output: reply.slice(0, 4000),
          confidence, latency_ms: latency,
          input_tokens: inTok, output_tokens: outTok,
          estimated_cost: cost,
          knowledge_source_ids: chunks.map((c: any) => c.knowledge_source_id).filter(Boolean),
          knowledge_article_ids: chunks.map((c: any) => c.knowledge_article_id).filter(Boolean),
        } as any).select("id").maybeSingle();

        if (interaction?.id) {
          await supabaseAdmin.from("ai_usage_records").insert({
            organization_id: ctx.auth.organizationId,
            agent_id: agentId, conversation_id: ctx.body.conversation_id ?? null,
            interaction_id: interaction.id, interaction_type: "api_invoke" as any,
            model: result.model,
            input_tokens: inTok, output_tokens: outTok,
            total_tokens: inTok + outTok,
            estimated_cost: cost, latency_ms: latency,
          } as any);
        }

        void auditApi({
          auth: ctx.auth, action: "api.ai.invoked", entityType: "ai_agent", entityId: agentId,
          metadata: { model: result.model, tokens_in: result.input_tokens, tokens_out: result.output_tokens, latency_ms: latency },
        });

        return apiOk({
          reply,
          confidence,
          model: result.model,
          latency_ms: latency,
          usage: {
            input_tokens: result.input_tokens,
            output_tokens: result.output_tokens,
            estimated_cost: cost,
          },
          sources: chunks.map((c: any) => ({
            article_id: c.knowledge_article_id,
            source_id: c.knowledge_source_id,
            similarity: c.similarity,
          })),
        });
      }),
    },
  },
});
