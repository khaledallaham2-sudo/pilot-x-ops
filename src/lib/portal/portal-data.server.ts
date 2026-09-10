// Server-only. Reusable, session-scoped data fetchers for the customer portal.
// Every read here derives the tenant/customer identity EXCLUSIVELY from the
// authenticated portal session (never from client-supplied ids).
import { isMessageCustomerVisible } from "./portal.server";

type Session = { organizationId: string; customerId: string };

export async function listPortalConversations(session: Session, limit = 50) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("conversations")
    .select("id, subject, status, priority, channel, messages(body, created_at)")
    .eq("organization_id", session.organizationId)
    .eq("customer_id", session.customerId)
    .in("channel", ["customer_portal", "email", "chat", "live_chat"])
    .eq("messages.is_internal", false)
    .in("messages.kind", ["customer", "agent", "ai"])
    .order("created_at", { referencedTable: "messages", ascending: false })
    .limit(1, { referencedTable: "messages" })
    .order("last_message_at", { ascending: false })
    .limit(limit);
  if (error) return [];
  // The staff inbox preview/count includes internal notes and must never leave it.
  return (data ?? []).map(({ messages, ...conversation }) => ({
    ...conversation,
    last_message_preview: messages[0]?.body?.slice(0, 200) ?? null,
    last_message_at: messages[0]?.created_at ?? null,
  }));
}

export async function getPortalConversation(session: Session, conversationId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: conv } = await supabaseAdmin
    .from("conversations")
    .select("id, subject, status, priority, channel, created_at, last_message_at, customer_id, organization_id")
    .eq("id", conversationId)
    .eq("organization_id", session.organizationId)
    .eq("customer_id", session.customerId)
    .maybeSingle();
  if (!conv) return null;

  const { data: rawMessages } = await supabaseAdmin
    .from("messages")
    .select("id, kind, body, author_name, created_at, is_internal")
    .eq("conversation_id", conv.id)
    .eq("organization_id", session.organizationId)
    .order("created_at", { ascending: true })
    .limit(500);
  const messages = ((rawMessages ?? []) as Array<{ kind: string | null; is_internal: boolean | null; id: string; body: string; author_name: string | null; created_at: string }>)
    .filter((m) => isMessageCustomerVisible(m))
    .map((m) => ({
      id: m.id,
      role: m.kind === "customer" ? "customer" : m.kind === "ai" ? "ai" : m.kind === "agent" ? "agent" : "system",
      body: m.body,
      author: m.author_name,
      at: m.created_at,
    }));

  return { conversation: conv, messages };
}

export async function listPortalTickets(session: Session, limit = 100) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("tickets")
    .select("id, number, title, status, priority, created_at, updated_at, conversation_id")
    .eq("organization_id", session.organizationId)
    .eq("customer_id", session.customerId)
    .order("created_at", { ascending: false })
    .limit(limit);
  return data ?? [];
}

export async function getPortalTicket(session: Session, ticketId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: ticket } = await supabaseAdmin
    .from("tickets")
    .select("id, number, title, description, status, priority, created_at, updated_at, conversation_id")
    .eq("id", ticketId)
    .eq("organization_id", session.organizationId)
    .eq("customer_id", session.customerId)
    .maybeSingle();
  if (!ticket) return null;
  const { data: comments } = await supabaseAdmin
    .from("ticket_comments")
    .select("id, body, created_at, author_user_id")
    .eq("ticket_id", ticket.id)
    .eq("organization_id", session.organizationId)
    .eq("visibility", "customer")
    .eq("is_internal", false)
    .order("created_at", { ascending: true })
    .limit(200);
  return { ticket, comments: comments ?? [] };
}

/**
 * Verify a conversation belongs to this portal session AND is in a state where
 * a customer reply is allowed. Returns the row or null.
 */
export async function assertReplyable(session: Session, conversationId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("conversations")
    .select("id, organization_id, customer_id, status, channel, ai_agent_id, ai_mode, channel_account_id")
    .eq("id", conversationId)
    .eq("organization_id", session.organizationId)
    .eq("customer_id", session.customerId)
    .maybeSingle();
  if (!data) return null;
  if (data.status === "closed") return null;
  return data;
}
