// Server-only. Triggers an AI reply on a visitor message using the service-role client.
// Mirrors the logic in respondAiFirst but does not require an authenticated user.

type SBAdmin = ReturnType<typeof import("@/integrations/supabase/client.server")["supabaseAdmin"]["from"]>["_type"] extends never
  ? any
  : any;

const KEYWORDS: Array<{ re: RegExp; reason: string }> = [
  { re: /\b(human|agent|person|representative|real person|speak to (a )?(person|human|agent))\b/i, reason: "human_requested" },
  { re: /\brefund\b/i, reason: "refund_keyword" },
  { re: /\b(bill|billing|invoice|charge|charged|payment)\b/i, reason: "billing_keyword" },
  { re: /\b(legal|lawyer|attorney|lawsuit|sue|court)\b/i, reason: "legal_keyword" },
  { re: /\b(security|hacked|breach|leak|stolen)\b/i, reason: "security_keyword" },
];
function classifyKeyword(text: string): string | null {
  for (const k of KEYWORDS) if (k.re.test(text)) return k.reason;
  return null;
}

function safeParseJSON(s: string): any | null {
  const m = s.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}

function buildSystemPrompt(agent: any, chunks: any[]): string {
  const kb = chunks.length
    ? chunks.map((c, i) => `[Source ${i + 1}]\n${c.content}`).join("\n\n")
    : "(no knowledge available)";
  return `You are ${agent.name}, a ${agent.role ?? "customer support"} assistant chatting live with a website visitor.
Tone: ${agent.tone ?? "friendly and concise"}.
${agent.custom_instructions ? `Instructions from the operator:\n${agent.custom_instructions}\n` : ""}
Company knowledge (use it; do NOT invent policies):
${kb}

Rules:
- Prefer knowledge over guessing. If unclear, say so and offer to escalate.
- Never fabricate order numbers, prices, or policies.
- Keep replies short and readable for chat.
- Respond with STRICT JSON: {"reply": string, "confidence": number 0..1, "should_escalate": boolean, "escalation_reason": string|null, "language": string, "sentiment": "positive|neutral|negative|angry", "intent": "general_question|billing|technical_support|refund|shipping|sales|account|human_request|other"}`;
}

export async function respondToVisitorMessage(opts: {
  conversationId: string;
  organizationId: string;
  customerMessage: string;
  sourceMessageId: string; // required: idempotency key (messages.id of the visitor message)
}): Promise<{ skipped?: string; escalated?: string; sent?: boolean }> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const supabase = supabaseAdmin as any;

  // ---- Idempotency: acquire a lock keyed to the source message ----
  // The UNIQUE PK on ai_response_locks.source_message_id guarantees only one
  // AI reply is ever generated per visitor message, even under concurrent
  // requests or retries. If the insert fails with a unique violation, another
  // request is already handling (or has handled) this message.
  const { error: lockErr } = await supabase.from("ai_response_locks").insert({
    source_message_id: opts.sourceMessageId,
    organization_id: opts.organizationId,
    conversation_id: opts.conversationId,
    status: "in_flight",
  });
  if (lockErr) {
    // 23505 = unique_violation → another request owns this message. Skip.
    if (String(lockErr.code ?? lockErr.message ?? "").includes("23505") || /duplicate/i.test(String(lockErr.message ?? ""))) {
      return { skipped: "duplicate_lock" };
    }
    // Other lock failures → record and bail (don't generate AI unguarded).
    console.error("[widget-ai] lock insert failed", lockErr);
    return { skipped: "lock_error" };
  }

  const { data: conv } = await supabase
    .from("conversations")
    .select("id, organization_id, ai_agent_id, ai_mode, ai_paused, ai_auto_message_count, assigned_user_id, status, channel_account_id")
    .eq("id", opts.conversationId)
    .maybeSingle();
  if (!conv) {
    await markLock(supabase, opts.sourceMessageId, "completed", null);
    return { skipped: "no_conversation", };
  }
  if (conv.ai_paused) {
    await markLock(supabase, opts.sourceMessageId, "completed", null);
    return { skipped: "paused" };
  }
  if (![ "ai_first", "fully_automated", "copilot"].includes(conv.ai_mode ?? "")) {
    await markLock(supabase, opts.sourceMessageId, "completed", null);
    return { skipped: "mode" };
  }
  // ---- P6 guards: closed conversation must not trigger AI ----
  if (conv.status === "closed" || conv.status === "resolved") {
    await markLock(supabase, opts.sourceMessageId, "completed", null);
    return { skipped: "closed_conversation" };
  }

  // ---- P6 guard: channel must still be connected + enabled ----
  if (conv.channel_account_id) {
    const { data: ca } = await supabase
      .from("channel_accounts")
      .select("status")
      .eq("id", conv.channel_account_id)
      .maybeSingle();
    if (!ca || ca.status !== "active") {
      await markLock(supabase, opts.sourceMessageId, "completed", null);
      return { skipped: "channel_disabled" };
    }
  }

  // Load agent (channel-configured or default active)
  let agent: any = null;
  if (conv.ai_agent_id) {
    const { data } = await supabase.from("ai_agents").select("*").eq("id", conv.ai_agent_id).maybeSingle();
    agent = data;
  }
  if (!agent) {
    const { data } = await supabase.from("ai_agents").select("*")
      .eq("organization_id", conv.organization_id)
      .in("status", ["active", "testing"])
      .order("created_at").limit(1).maybeSingle();
    agent = data;
  }
  // ---- P6 guard: agent must be active ----
  if (!agent || agent.status !== "active") {
    await markLock(supabase, opts.sourceMessageId, "completed", null);
    return { skipped: "no_agent" };
  }
  if (conv.ai_mode === "copilot") {
    await markLock(supabase, opts.sourceMessageId, "completed", null);
    return { skipped: "copilot_mode" };
  }
  if (!agent.auto_send_enabled) {
    await markLock(supabase, opts.sourceMessageId, "completed", null);
    return { skipped: "auto_send_off" };
  }

  if ((conv.ai_auto_message_count ?? 0) >= (agent.max_messages_before_escalation ?? 5)) {
    await escalate(supabase, conv, agent, "max_messages", "Reached max automated messages");
    await markLock(supabase, opts.sourceMessageId, "completed", null);
    return { escalated: "max_messages" };
  }

  const kw = classifyKeyword(opts.customerMessage);
  if (kw === "human_requested") {
    await escalate(supabase, conv, agent, "human_requested", "Customer asked for a person");
    await markLock(supabase, opts.sourceMessageId, "completed", null);
    return { escalated: "human_requested" };
  }

  const { chat, embed, estimateCost } = await import("@/lib/ai/gateway.server");

  // Retrieve knowledge (agent-scoped RPC)
  let chunks: any[] = [];
  try {
    const q = opts.customerMessage.trim();
    if (q) {
      const emb = await embed(q);
      const { data } = await supabase.rpc("match_knowledge_chunks", {
        _org: conv.organization_id,
        _agent: agent.id,
        _embedding: emb as unknown as string,
        _limit: 5,
      });
      chunks = (data ?? []) as any[];
    }
  } catch { /* no-op */ }

  // Load short history
  const { data: hist } = await supabase
    .from("messages")
    .select("kind, body")
    .eq("conversation_id", conv.id)
    .eq("is_internal", false)
    .order("created_at", { ascending: false })
    .limit(12);
  const history = ((hist ?? []) as any[]).reverse();

  let result;
  try {
    result = await chat({
      model: agent.model,
      temperature: 0.4,
      json: true,
      messages: [
        { role: "system" as const, content: buildSystemPrompt(agent, chunks) },
        ...history.map((m: any) => ({
          role: (m.kind === "customer" ? "user" as const : "assistant" as const),
          content: m.body,
        })),
      ],
    });
  } catch (e: any) {
    await escalate(supabase, conv, agent, "ai_failure", e?.message);
    await markLock(supabase, opts.sourceMessageId, "failed", null);
    return { escalated: "ai_failure" };
  }

  const parsed = safeParseJSON(result.text) ?? { reply: result.text, confidence: 0.4 };
  const cost = estimateCost(result.model, result.input_tokens, result.output_tokens);

  const escalate_reason =
    parsed.should_escalate ? (parsed.escalation_reason ?? "low_confidence")
    : (parsed.confidence ?? 0) < (agent.confidence_threshold ?? 0.7) ? "low_confidence"
    : classifyKeyword(opts.customerMessage);

  // Log interaction + usage
  const { data: interaction } = await supabase.from("ai_interactions").insert({
    organization_id: conv.organization_id,
    agent_id: agent.id,
    conversation_id: conv.id,
    kind: "automatic_reply",
    model: result.model,
    input_summary: opts.customerMessage.slice(0, 300),
    output: parsed.reply,
    confidence: parsed.confidence ?? null,
    latency_ms: result.latency_ms,
    input_tokens: result.input_tokens,
    output_tokens: result.output_tokens,
    estimated_cost: cost,
    knowledge_source_ids: chunks.map((c: any) => c.knowledge_source_id).filter(Boolean),
    knowledge_article_ids: chunks.map((c: any) => c.knowledge_article_id).filter(Boolean),
    escalation_triggered: !!escalate_reason,
    escalation_reason: escalate_reason,
  }).select("id").maybeSingle();

  if (interaction?.id) {
    await supabase.from("ai_usage_records").insert({
      organization_id: conv.organization_id,
      agent_id: agent.id,
      conversation_id: conv.id,
      interaction_id: interaction.id,
      interaction_type: "automatic_reply",
      model: result.model,
      input_tokens: result.input_tokens ?? null,
      output_tokens: result.output_tokens ?? null,
      total_tokens: (result.input_tokens ?? 0) + (result.output_tokens ?? 0) || null,
      estimated_cost: cost,
      latency_ms: result.latency_ms,
    });
  }

  if (escalate_reason) {
    await escalate(supabase, conv, agent, escalate_reason, parsed.reply?.slice(0, 200));
    await markLock(supabase, opts.sourceMessageId, "completed", interaction?.id ?? null);
    return { escalated: escalate_reason };
  }

  await supabase.from("messages").insert({
    conversation_id: conv.id,
    organization_id: conv.organization_id,
    kind: "ai",
    body: parsed.reply,
    is_internal: false,
    author_name: agent.name,
    delivery_status: "sent",
    sent_at: new Date().toISOString(),
  });
  await supabase.from("conversations").update({
    ai_auto_message_count: (conv.ai_auto_message_count ?? 0) + 1,
    ai_handled: true,
    sentiment: parsed.sentiment ?? null,
    intent: parsed.intent ?? null,
    detected_language: parsed.language ?? null,
  }).eq("id", conv.id);

  await markLock(supabase, opts.sourceMessageId, "completed", interaction?.id ?? null);

  return { sent: true };
}

// Mark the idempotency lock as completed/failed.
async function markLock(supabase: any, sourceMessageId: string, status: "completed" | "failed", interactionId: string | null) {
  try {
    await supabase.from("ai_response_locks").update({
      status,
      ai_interaction_id: interactionId,
      completed_at: new Date().toISOString(),
    }).eq("source_message_id", sourceMessageId);
  } catch { /* best-effort */ }
}

async function escalate(supabase: any, conv: any, agent: any, reason: string, detail?: string | null) {
  await supabase.from("ai_escalations").insert({
    organization_id: conv.organization_id,
    conversation_id: conv.id,
    agent_id: agent?.id ?? null,
    reason,
    detail: detail?.slice(0, 500) ?? null,
  });
  await supabase.from("conversation_events").insert({
    conversation_id: conv.id,
    organization_id: conv.organization_id,
    event_type: "ai_escalated",
    metadata: { reason, detail: detail?.slice(0, 200) ?? null },
  });
  await supabase.from("conversations").update({ ai_paused: true }).eq("id", conv.id);
  if (conv.assigned_user_id) {
    await supabase.from("notifications").insert({
      organization_id: conv.organization_id,
      user_id: conv.assigned_user_id,
      kind: "ai_escalation",
      title: "AI escalated a chat",
      body: detail ?? reason,
      link: `/app/inbox?c=${conv.id}`,
    });
  }
}
