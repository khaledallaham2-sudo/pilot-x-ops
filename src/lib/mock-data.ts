// Realistic mock data for OpsPilot demo — Northstar Commerce (fictional DTC brand)
export const ORG = {
  name: "Northstar Commerce",
  plan: "Business",
  domain: "northstar.co",
};

export const CURRENT_USER = {
  name: "Khaled Rahman",
  email: "khaled@northstar.co",
  role: "Owner",
  initials: "KR",
};

export const TEAM = [
  { id: "u1", name: "Khaled Rahman", email: "khaled@northstar.co", role: "Owner", team: "Leadership", status: "online", lastActive: "now", assigned: 4, initials: "KR" },
  { id: "u2", name: "Sarah Whitmore", email: "sarah@northstar.co", role: "Admin", team: "Customer Support", status: "online", lastActive: "2m ago", assigned: 12, initials: "SW" },
  { id: "u3", name: "Michael Osei", email: "michael@northstar.co", role: "Manager", team: "Technical Support", status: "away", lastActive: "18m ago", assigned: 7, initials: "MO" },
  { id: "u4", name: "Priya Ramanathan", email: "priya@northstar.co", role: "Agent", team: "Customer Support", status: "online", lastActive: "1m ago", assigned: 9, initials: "PR" },
  { id: "u5", name: "Daniel Fischer", email: "daniel@northstar.co", role: "Agent", team: "Billing", status: "offline", lastActive: "3h ago", assigned: 3, initials: "DF" },
  { id: "u6", name: "Yui Nakamura", email: "yui@northstar.co", role: "Agent", team: "Customer Support", status: "online", lastActive: "5m ago", assigned: 6, initials: "YN" },
  { id: "u7", name: "Marcus Bell", email: "marcus@northstar.co", role: "Viewer", team: "Leadership", status: "offline", lastActive: "yesterday", assigned: 0, initials: "MB" },
];

export const CUSTOMERS = [
  { id: "c1", name: "Elena Vasquez", email: "elena.vasquez@atlaspay.com", company: "Atlas Payments", status: "VIP", tags: ["enterprise", "priority"], lastContact: "12m ago", conversations: 8, tickets: 2, csat: 4.9, owner: "Sarah Whitmore", initials: "EV" },
  { id: "c2", name: "Tomas Berg", email: "tomas@northfjord.no", company: "Northfjord Logistics", status: "Active", tags: ["shipping"], lastContact: "1h ago", conversations: 4, tickets: 1, csat: 4.5, owner: "Priya Ramanathan", initials: "TB" },
  { id: "c3", name: "Amara Okafor", email: "amara@brightloop.io", company: "Brightloop Studio", status: "Active", tags: ["design", "startup"], lastContact: "3h ago", conversations: 12, tickets: 0, csat: 5.0, owner: "Yui Nakamura", initials: "AO" },
  { id: "c4", name: "Jasper Klein", email: "jasper.k@meridiancraft.com", company: "Meridian Craft", status: "Trial", tags: ["evaluating"], lastContact: "yesterday", conversations: 2, tickets: 0, csat: 4.2, owner: "Sarah Whitmore", initials: "JK" },
  { id: "c5", name: "Rosa Delgado", email: "rosa@casaverde.mx", company: "Casa Verde", status: "Active", tags: ["returns"], lastContact: "22m ago", conversations: 6, tickets: 3, csat: 3.8, owner: "Michael Osei", initials: "RD" },
  { id: "c6", name: "Henrik Solberg", email: "henrik@fjellgruppen.no", company: "Fjellgruppen", status: "Active", tags: ["enterprise"], lastContact: "5m ago", conversations: 9, tickets: 1, csat: 4.7, owner: "Daniel Fischer", initials: "HS" },
  { id: "c7", name: "Mei-Ling Chen", email: "mei@taipeitextiles.tw", company: "Taipei Textiles", status: "Active", tags: ["wholesale"], lastContact: "2h ago", conversations: 5, tickets: 0, csat: 4.6, owner: "Yui Nakamura", initials: "MC" },
  { id: "c8", name: "Idris Al-Mansour", email: "idris@dunecoast.ae", company: "Dunecoast Retail", status: "Churned", tags: ["at-risk"], lastContact: "4d ago", conversations: 3, tickets: 2, csat: 2.9, owner: "Sarah Whitmore", initials: "IA" },
];

export const COMPANIES = [
  { id: "co1", name: "Atlas Payments", domain: "atlaspay.com", industry: "Fintech", size: "500-1000", country: "United States", owner: "Sarah Whitmore", customers: 14, conversations: 22, tickets: 4, tags: ["enterprise"], plan: "Enterprise" },
  { id: "co2", name: "Northfjord Logistics", domain: "northfjord.no", industry: "Logistics", size: "100-500", country: "Norway", owner: "Priya Ramanathan", customers: 8, conversations: 11, tickets: 2, tags: ["shipping"], plan: "Business" },
  { id: "co3", name: "Brightloop Studio", domain: "brightloop.io", industry: "Creative", size: "10-50", country: "Nigeria", owner: "Yui Nakamura", customers: 5, conversations: 18, tickets: 0, tags: ["startup"], plan: "Professional" },
  { id: "co4", name: "Meridian Craft", domain: "meridiancraft.com", industry: "Retail", size: "10-50", country: "Germany", owner: "Sarah Whitmore", customers: 3, conversations: 4, tickets: 0, tags: ["trial"], plan: "Trial" },
  { id: "co5", name: "Casa Verde", domain: "casaverde.mx", industry: "Home Goods", size: "50-100", country: "Mexico", owner: "Michael Osei", customers: 7, conversations: 14, tickets: 3, tags: ["returns"], plan: "Business" },
  { id: "co6", name: "Fjellgruppen", domain: "fjellgruppen.no", industry: "Outdoor", size: "500-1000", country: "Norway", owner: "Daniel Fischer", customers: 11, conversations: 27, tickets: 5, tags: ["enterprise"], plan: "Enterprise" },
];

export const CONVERSATIONS = [
  { id: "cv1", customer: "Elena Vasquez", initials: "EV", preview: "The webhook payload is arriving without the transaction_id field for refund events…", channel: "Email", assigned: "Sarah W.", timestamp: "12m", unread: true, priority: "urgent", ai: "escalated", sla: "at-risk" },
  { id: "cv2", customer: "Amara Okafor", initials: "AO", preview: "Loving the new dashboard. Quick q — can I export CSAT by segment?", channel: "Chat", assigned: "AI · Alex", timestamp: "18m", unread: true, priority: "normal", ai: "handling", sla: "ok" },
  { id: "cv3", customer: "Rosa Delgado", initials: "RD", preview: "My return shipment shows delivered but I never received a refund confirmation.", channel: "Email", assigned: "Michael O.", timestamp: "42m", unread: false, priority: "high", ai: "copilot", sla: "ok" },
  { id: "cv4", customer: "Tomas Berg", initials: "TB", preview: "Can we schedule a call about the enterprise plan pricing tiers?", channel: "Chat", assigned: "Priya R.", timestamp: "1h", unread: false, priority: "normal", ai: "off", sla: "ok" },
  { id: "cv5", customer: "Henrik Solberg", initials: "HS", preview: "Order #48291 arrived damaged. Attaching photos.", channel: "Email", assigned: "Unassigned", timestamp: "1h", unread: true, priority: "high", ai: "handling", sla: "at-risk" },
  { id: "cv6", customer: "Mei-Ling Chen", initials: "MC", preview: "Wholesale rate sheet request for Q2 shipments.", channel: "Email", assigned: "Yui N.", timestamp: "2h", unread: false, priority: "normal", ai: "off", sla: "ok" },
  { id: "cv7", customer: "Jasper Klein", initials: "JK", preview: "Trial ends tomorrow — any chance we can extend by a week?", channel: "Chat", assigned: "AI · Alex", timestamp: "3h", unread: false, priority: "normal", ai: "handling", sla: "ok" },
  { id: "cv8", customer: "Idris Al-Mansour", initials: "IA", preview: "Cancelling my account. The integration never worked reliably.", channel: "Email", assigned: "Sarah W.", timestamp: "4h", unread: false, priority: "urgent", ai: "escalated", sla: "breached" },
];

export const CONVERSATION_THREAD = [
  { id: "m1", author: "Elena Vasquez", role: "customer", initials: "EV", time: "10:24 AM", body: "Hey team — we're integrating your webhooks for refund reconciliation and the payload arriving from `refund.completed` events is missing the `transaction_id` field. Docs say it should be there. Am I missing a config?" },
  { id: "m2", author: "AI · Alex", role: "ai", initials: "AL", time: "10:25 AM", body: "Hi Elena — thanks for the detail. I checked our webhook event schema: `transaction_id` is included on `refund.completed` only when the parent charge was created via API (not dashboard). Can you confirm how these charges were created?", confidence: 0.86 },
  { id: "m3", author: "Elena Vasquez", role: "customer", initials: "EV", time: "10:31 AM", body: "They're all API-created. So it should be present. Something is off." },
  { id: "m4", author: "System", role: "system", initials: "", time: "10:31 AM", body: "AI confidence dropped below 0.60 — escalating to Sarah Whitmore." },
  { id: "m5", author: "Sarah Whitmore", role: "human", initials: "SW", time: "10:34 AM", body: "Elena — Sarah here. Taking over. Can you send one example event ID? I'll trace it through our pipeline right now." },
  { id: "m6", author: "Sarah Whitmore", role: "note", initials: "SW", time: "10:35 AM", body: "Internal note: this looks related to the webhook regression we shipped Friday. Flagging @michael." },
];

export const TICKETS = [
  { id: "T-4821", title: "Webhook refund events missing transaction_id", customer: "Elena Vasquez", company: "Atlas Payments", assignee: "Sarah Whitmore", status: "In Progress", priority: "Urgent", created: "2h ago", due: "Today", sla: "at-risk" },
  { id: "T-4820", title: "Damaged shipment — Order #48291", customer: "Henrik Solberg", company: "Fjellgruppen", assignee: "Unassigned", status: "Open", priority: "High", created: "1h ago", due: "Tomorrow", sla: "ok" },
  { id: "T-4819", title: "Refund not received after return", customer: "Rosa Delgado", company: "Casa Verde", assignee: "Michael Osei", status: "Waiting on Customer", priority: "High", created: "5h ago", due: "Tomorrow", sla: "ok" },
  { id: "T-4818", title: "Wholesale rate sheet request", customer: "Mei-Ling Chen", company: "Taipei Textiles", assignee: "Yui Nakamura", status: "In Progress", priority: "Normal", created: "yesterday", due: "Fri", sla: "ok" },
  { id: "T-4817", title: "Enterprise pricing discussion", customer: "Tomas Berg", company: "Northfjord Logistics", assignee: "Priya Ramanathan", status: "Open", priority: "Normal", created: "yesterday", due: "Fri", sla: "ok" },
  { id: "T-4816", title: "CSAT export by segment", customer: "Amara Okafor", company: "Brightloop Studio", assignee: "AI · Alex", status: "Resolved", priority: "Low", created: "2d ago", due: "—", sla: "ok" },
  { id: "T-4815", title: "Cancellation — integration reliability", customer: "Idris Al-Mansour", company: "Dunecoast Retail", assignee: "Sarah Whitmore", status: "Open", priority: "Urgent", created: "4h ago", due: "Today", sla: "breached" },
];

export const AI_AGENTS = [
  { id: "a1", name: "Alex", role: "Customer Support AI", status: "Active", channels: ["Chat", "Email"], resolution: 74, handled: 1284, csat: 4.6, lastActive: "just now", initials: "AL", tone: "Friendly" },
  { id: "a2", name: "Maya", role: "Order Support AI", status: "Active", channels: ["Email"], resolution: 68, handled: 842, csat: 4.4, lastActive: "1m ago", initials: "MA", tone: "Concise" },
  { id: "a3", name: "Nova", role: "Technical Support AI", status: "Testing", channels: ["Chat"], resolution: 61, handled: 210, csat: 4.2, lastActive: "8m ago", initials: "NV", tone: "Professional" },
  { id: "a4", name: "Kai", role: "Billing Assistant", status: "Draft", channels: [], resolution: 0, handled: 0, csat: 0, lastActive: "—", initials: "KA", tone: "Empathetic" },
];

export const KNOWLEDGE = [
  { id: "k1", title: "Refund policy & timelines", collection: "Billing", type: "Article", updated: "2d ago", status: "Published", uses: 342, agents: ["Alex", "Maya"] },
  { id: "k2", title: "Webhook events reference", collection: "Developer", type: "Article", updated: "5d ago", status: "Published", uses: 128, agents: ["Alex", "Nova"] },
  { id: "k3", title: "Shipping zones & carriers", collection: "Shipping", type: "Article", updated: "1w ago", status: "Published", uses: 512, agents: ["Alex", "Maya"] },
  { id: "k4", title: "Enterprise plan features", collection: "Products", type: "Article", updated: "3d ago", status: "Published", uses: 89, agents: ["Alex"] },
  { id: "k5", title: "northstar.co/help — crawled site", collection: "Website", type: "Web Crawl", updated: "6h ago", status: "Synced", uses: 1204, agents: ["Alex", "Maya", "Nova"] },
  { id: "k6", title: "Return authorization SOP", collection: "Operations", type: "PDF", updated: "2w ago", status: "Published", uses: 76, agents: ["Maya"] },
  { id: "k7", title: "Common billing FAQs", collection: "Billing", type: "FAQ", updated: "1d ago", status: "Draft", uses: 0, agents: [] },
];

export const KNOWLEDGE_GAPS = [
  { question: "How do I connect Shopify subscription plans?", frequency: 34, lastAsked: "1h ago", status: "Open" },
  { question: "Do you support GDPR data export via API?", frequency: 22, lastAsked: "3h ago", status: "Open" },
  { question: "What's the SLA for enterprise webhooks?", frequency: 17, lastAsked: "yesterday", status: "In Review" },
  { question: "Can I bulk update customer tags via CSV?", frequency: 14, lastAsked: "2d ago", status: "Open" },
];

export const AUTOMATIONS = [
  { id: "au1", name: "VIP customer routing", trigger: "New conversation", status: "Active", runs: 428, success: 99.5, lastRun: "3m ago" },
  { id: "au2", name: "Escalate urgent keywords", trigger: "Message contains keyword", status: "Active", runs: 1204, success: 98.1, lastRun: "just now" },
  { id: "au3", name: "After-hours AI takeover", trigger: "Business hours ended", status: "Active", runs: 89, success: 100, lastRun: "yesterday" },
  { id: "au4", name: "Negative sentiment alert", trigger: "Sentiment detected", status: "Active", runs: 214, success: 96.7, lastRun: "22m ago" },
  { id: "au5", name: "Auto-tag billing questions", trigger: "New conversation", status: "Paused", runs: 892, success: 94.2, lastRun: "3d ago" },
  { id: "au6", name: "Low-confidence AI escalation", trigger: "AI confidence below 0.6", status: "Active", runs: 156, success: 99.2, lastRun: "12m ago" },
];

export const TASKS = [
  { id: "tk1", title: "Follow up with Atlas Payments re: webhook fix", assignee: "Sarah Whitmore", due: "Today", priority: "High", status: "In Progress", related: "T-4821" },
  { id: "tk2", title: "Review Q1 CSAT trend for Casa Verde", assignee: "Michael Osei", due: "Fri", priority: "Normal", status: "Open", related: "Casa Verde" },
  { id: "tk3", title: "Update refund knowledge article", assignee: "Yui Nakamura", due: "Mon", priority: "Normal", status: "Open", related: "k1" },
  { id: "tk4", title: "Train Nova on new API v3 endpoints", assignee: "Michael Osei", due: "Wed", priority: "High", status: "Open", related: "Nova" },
  { id: "tk5", title: "Close out cancellation escalation", assignee: "Sarah Whitmore", due: "Overdue", priority: "Urgent", status: "In Progress", related: "T-4815" },
];

export const NOTIFICATIONS = [
  { id: "n1", text: "AI escalated conversation with Elena Vasquez", time: "12m ago", unread: true, type: "escalation" },
  { id: "n2", text: "T-4815 SLA breached — Idris Al-Mansour", time: "22m ago", unread: true, type: "sla" },
  { id: "n3", text: "Priya assigned you to T-4820", time: "1h ago", unread: true, type: "assignment" },
  { id: "n4", text: "New 5-star CSAT from Amara Okafor", time: "2h ago", unread: false, type: "csat" },
  { id: "n5", text: "Knowledge sync completed — northstar.co/help", time: "6h ago", unread: false, type: "system" },
];

// Chart data
export const CONVO_VOLUME = [
  { day: "Mon", human: 82, ai: 214 },
  { day: "Tue", human: 76, ai: 246 },
  { day: "Wed", human: 91, ai: 268 },
  { day: "Thu", human: 84, ai: 302 },
  { day: "Fri", human: 102, ai: 341 },
  { day: "Sat", human: 48, ai: 189 },
  { day: "Sun", human: 41, ai: 172 },
];

export const CSAT_TREND = [
  { day: "Mon", csat: 4.3 },
  { day: "Tue", csat: 4.5 },
  { day: "Wed", csat: 4.4 },
  { day: "Thu", csat: 4.6 },
  { day: "Fri", csat: 4.7 },
  { day: "Sat", csat: 4.6 },
  { day: "Sun", csat: 4.8 },
];

export const CHANNEL_MIX = [
  { name: "Chat", value: 48 },
  { name: "Email", value: 34 },
  { name: "Portal", value: 12 },
  { name: "API", value: 6 },
];

export const ACTIVITY = [
  { icon: "sparkles", text: "AI · Alex resolved conversation with Amara Okafor", time: "2m ago" },
  { icon: "user-plus", text: "Priya assigned T-4820 to Michael Osei", time: "12m ago" },
  { icon: "message-square", text: "New conversation from Henrik Solberg", time: "18m ago" },
  { icon: "star", text: "5-star CSAT received from Brightloop Studio", time: "42m ago" },
  { icon: "book-open", text: "Knowledge article 'Refund policy' updated", time: "1h ago" },
  { icon: "zap", text: "Automation 'VIP routing' fired 3 times", time: "1h ago" },
  { icon: "alert-triangle", text: "SLA breach warning on T-4815", time: "2h ago" },
];

export const INTEGRATIONS = [
  { name: "Gmail", category: "Communication", connected: true, description: "Sync inbox emails as conversations" },
  { name: "Outlook", category: "Communication", connected: false, description: "Microsoft 365 email support" },
  { name: "Slack", category: "Productivity", connected: true, description: "Notifications and internal collaboration" },
  { name: "Shopify", category: "Ecommerce", connected: true, description: "Order and customer context" },
  { name: "Stripe", category: "Ecommerce", connected: true, description: "Payments and subscription data" },
  { name: "HubSpot", category: "CRM", connected: false, description: "Two-way CRM sync" },
  { name: "Salesforce", category: "CRM", connected: false, description: "Enterprise CRM connection" },
  { name: "Zapier", category: "Productivity", connected: false, description: "3000+ app automations" },
  { name: "WhatsApp Business", category: "Communication", connected: false, description: "WhatsApp inbox channel" },
  { name: "Instagram", category: "Communication", connected: false, description: "DM and comments inbox" },
  { name: "Messenger", category: "Communication", connected: false, description: "Facebook Messenger inbox" },
  { name: "Webhooks", category: "Developer", connected: true, description: "Custom webhook endpoints" },
];
