// Server-only. Small wrapper around Lovable AI Gateway.
const BASE = "https://ai.gateway.lovable.dev/v1";

function key() {
  const k = process.env.LOVABLE_API_KEY;
  if (!k) throw new Error("LOVABLE_API_KEY not configured");
  return k;
}

function commonHeaders() {
  return {
    "Content-Type": "application/json",
    "Lovable-API-Key": key(),
    "X-Lovable-AIG-SDK": "opspilot-runtime",
  };
}

export type ChatMsg = { role: "system" | "user" | "assistant"; content: string };

export type ChatResult = {
  text: string;
  model: string;
  latency_ms: number;
  input_tokens?: number;
  output_tokens?: number;
  total_tokens?: number;
};

export async function chat(opts: {
  model?: string;
  messages: ChatMsg[];
  json?: boolean;
  temperature?: number;
}): Promise<ChatResult> {
  const model = opts.model || "google/gemini-3.5-flash";
  const t0 = Date.now();
  const res = await fetch(`${BASE}/chat/completions`, {
    method: "POST",
    headers: commonHeaders(),
    body: JSON.stringify({
      model,
      messages: opts.messages,
      ...(opts.json ? { response_format: { type: "json_object" } } : {}),
      ...(opts.temperature != null ? { temperature: opts.temperature } : {}),
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    if (res.status === 429) throw new Error("AI rate limit — please retry shortly.");
    if (res.status === 402) throw new Error("AI credits exhausted for this workspace.");
    throw new Error(`AI gateway ${res.status}: ${body.slice(0, 200)}`);
  }
  const data = (await res.json()) as {
    choices: Array<{ message: { content: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    model?: string;
  };
  return {
    text: data.choices?.[0]?.message?.content ?? "",
    model: data.model || model,
    latency_ms: Date.now() - t0,
    input_tokens: data.usage?.prompt_tokens,
    output_tokens: data.usage?.completion_tokens,
    total_tokens: data.usage?.total_tokens,
  };
}

export async function embed(text: string, model = "google/gemini-embedding-001"): Promise<number[]> {
  const res = await fetch(`${BASE}/embeddings`, {
    method: "POST",
    headers: commonHeaders(),
    body: JSON.stringify({ model, input: text }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Embedding gateway ${res.status}: ${body.slice(0, 200)}`);
  }
  const data = (await res.json()) as { data: Array<{ embedding: number[] }> };
  return data.data[0].embedding;
}

// Cheap heuristic pricing per 1M tokens (USD). Adjust as needed.
const PRICING: Record<string, { in: number; out: number }> = {
  "google/gemini-3.5-flash": { in: 0.075, out: 0.3 },
  "google/gemini-3.1-flash-lite": { in: 0.04, out: 0.15 },
  "google/gemini-3.1-pro-preview": { in: 1.25, out: 5 },
  "google/gemini-embedding-001": { in: 0.02, out: 0 },
};
export function estimateCost(model: string, input?: number, output?: number) {
  const p = PRICING[model] ?? { in: 0.1, out: 0.3 };
  return ((input ?? 0) * p.in + (output ?? 0) * p.out) / 1_000_000;
}
