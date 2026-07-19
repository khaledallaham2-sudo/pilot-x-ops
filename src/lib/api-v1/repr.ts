// Public API representations. NEVER leak internal audit metadata, RLS
// helper columns, or AI operational internals through the wire.

export function customerRepr(r: any) {
  return {
    id: r.id,
    name: r.full_name,
    email: r.email,
    phone: r.phone,
    location: r.location,
    company_id: r.company_id,
    notes: r.notes,
    lifetime_value: r.lifetime_value,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

export function companyRepr(r: any) {
  return {
    id: r.id,
    name: r.name,
    domain: r.domain,
    industry: r.industry,
    size: r.size,
    website: r.website,
    notes: r.notes,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

export function conversationRepr(r: any) {
  return {
    id: r.id,
    subject: r.subject,
    channel: r.channel,
    status: r.status,
    priority: r.priority,
    customer_id: r.customer_id,
    assigned_user_id: r.assigned_user_id,
    assigned_team_id: r.assigned_team_id,
    ai_mode: r.ai_mode,
    ai_paused: r.ai_paused,
    message_count: r.message_count,
    last_message_at: r.last_message_at,
    last_message_preview: r.last_message_preview,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

export function messageRepr(r: any) {
  return {
    id: r.id,
    conversation_id: r.conversation_id,
    kind: r.kind,
    body: r.body,
    is_internal: r.is_internal,
    author_name: r.author_name,
    delivery_status: r.delivery_status,
    created_at: r.created_at,
  };
}

export function ticketRepr(r: any) {
  return {
    id: r.id,
    number: r.number,
    title: r.title,
    description: r.description,
    status: r.status,
    priority: r.priority,
    customer_id: r.customer_id,
    company_id: r.company_id,
    conversation_id: r.conversation_id,
    assigned_user_id: r.assigned_user_id,
    assigned_team_id: r.assigned_team_id,
    due_at: r.due_at,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

export function taskRepr(r: any) {
  return {
    id: r.id,
    title: r.title,
    description: r.description,
    status: r.status,
    priority: r.priority,
    assigned_user_id: r.assigned_user_id,
    due_at: r.due_at,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

export function tagRepr(r: any) {
  return { id: r.id, name: r.name, color: r.color, created_at: r.created_at };
}
