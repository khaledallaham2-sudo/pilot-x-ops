import { createFileRoute, useSearch, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AppShell, EmptyState } from "@/components/app-shell";
import { supabase } from "@/integrations/supabase/client";
import { useAuth, useCurrentOrg } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { relativeTime, initialsOf } from "@/lib/format";
import { Inbox as InboxIcon, MessageSquare, StickyNote, Send, Search, CheckCircle2, ArchiveX, User, Tag as TagIcon, Loader2, X, Sparkles, Wand2, Hand } from "lucide-react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { generateReply, transformText, setConversationMode, takeOverConversation, returnToAi, recordDraftOutcome } from "@/lib/ai/ai.functions";
import { sendEmailReply } from "@/lib/email/email.functions";
import { escapePostgrestContainsValue } from "@/lib/postgrest-escape";


type FilterKey = "all" | "mine" | "unassigned" | "pending" | "resolved" | "closed";

export const Route = createFileRoute("/app/inbox")({
  head: () => ({ meta: [{ title: "Inbox — OpsPilot" }] }),
  validateSearch: (s: Record<string, unknown>) => ({ c: typeof s.c === "string" ? s.c : undefined, f: typeof s.f === "string" ? (s.f as FilterKey) : undefined }),
  component: InboxPage,
});

function InboxPage() {
  const { c: selectedFromUrl, f } = useSearch({ from: "/app/inbox" });
  const nav = useNavigate();
  const { orgId } = useCurrentOrg();
  const { user } = useAuth();
  const [filter, setFilter] = useState<FilterKey>(f ?? "all");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<string | undefined>(selectedFromUrl);

  useEffect(() => { setSelected(selectedFromUrl); }, [selectedFromUrl]);

  const { data: convs, isLoading } = useQuery({
    queryKey: ["inbox", orgId, filter, q, user?.id],
    enabled: !!orgId,
    queryFn: async () => {
      let query = supabase.from("conversations")
        .select("id, subject, last_message_preview, last_message_at, status, priority, is_unread, ai_handled, assigned_user_id, customers(id, full_name, email)")
        .eq("organization_id", orgId!)
        .order("last_message_at", { ascending: false })
        .limit(60);
      if (filter === "mine") query = query.eq("assigned_user_id", user!.id).in("status", ["open", "pending"]);
      else if (filter === "unassigned") query = query.is("assigned_user_id", null).is("assigned_team_id", null).in("status", ["open", "pending"]);
      else if (filter === "pending") query = query.eq("status", "pending");
      else if (filter === "resolved") query = query.eq("status", "resolved");
      else if (filter === "closed") query = query.eq("status", "closed");
      else query = query.in("status", ["open", "pending"]);
      if (q) { const s = escapePostgrestContainsValue(q); query = query.or(`subject.ilike.${s},last_message_preview.ilike.${s}`); }
      const { data, error } = await query;
      if (error) throw error;
      return data ?? [];
    },
  });

  useEffect(() => {
    if (!selected && convs && convs.length > 0) {
      const first = convs[0].id;
      setSelected(first);
      nav({ to: "/app/inbox", search: { c: first, f: filter } as never, replace: true });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [convs]);

  return (
    <AppShell title="Inbox" subtitle={`${convs?.length ?? 0} conversations`}>
      <div className="flex h-full">
        {/* List */}
        <div className="w-[360px] shrink-0 border-r border-border flex flex-col">
          <div className="p-3 border-b border-border space-y-2">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search conversations…" className="h-8 pl-8 text-sm" />
            </div>
            <div className="flex gap-1 overflow-x-auto">
              {(["all","mine","unassigned","pending","resolved","closed"] as FilterKey[]).map((k) => (
                <button key={k} onClick={() => setFilter(k)}
                  className={`px-2.5 py-1 rounded text-[11px] capitalize whitespace-nowrap ${filter === k ? "bg-primary/15 text-primary" : "text-muted-foreground hover:bg-accent/40"}`}>
                  {k}
                </button>
              ))}
            </div>
          </div>
          <div className="flex-1 overflow-y-auto">
            {isLoading ? (
              <div className="p-8 flex justify-center"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>
            ) : (convs ?? []).length === 0 ? (
              <div className="p-8 text-center text-xs text-muted-foreground">No conversations match.</div>
            ) : convs!.map((c) => {
              const active = c.id === selected;
              return (
                <button key={c.id} onClick={() => { setSelected(c.id); nav({ to: "/app/inbox", search: { c: c.id, f: filter } as never, replace: true }); }}
                  className={`w-full text-left px-3 py-3 border-b border-border transition-colors ${active ? "bg-accent/50" : "hover:bg-accent/25"}`}>
                  <div className="flex items-start gap-3">
                    <div className="h-8 w-8 rounded-full bg-gradient-to-br from-chart-4 to-primary flex items-center justify-center text-[11px] font-semibold text-primary-foreground shrink-0">
                      {initialsOf(c.customers?.full_name)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`text-[13px] truncate ${c.is_unread ? "font-semibold" : "font-medium"}`}>{c.customers?.full_name ?? "Unknown"}</span>
                        <span className="text-[10px] text-muted-foreground ml-auto shrink-0">{relativeTime(c.last_message_at)}</span>
                      </div>
                      <div className="text-[12px] text-muted-foreground truncate">{c.subject ?? "(no subject)"}</div>
                      <div className="text-[11px] text-muted-foreground/80 truncate mt-0.5">{c.last_message_preview}</div>
                      <div className="flex items-center gap-1 mt-1">
                        {c.priority !== "normal" && <span className={`text-[10px] px-1.5 py-0.5 rounded ${c.priority === "urgent" ? "bg-danger/15 text-danger" : c.priority === "high" ? "bg-warning/15 text-warning" : "bg-muted text-muted-foreground"}`}>{c.priority}</span>}
                        {c.ai_handled && <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/15 text-primary">AI</span>}
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground capitalize">{c.status}</span>
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Detail */}
        {selected ? <ConversationDetail key={selected} conversationId={selected} /> : (
          <EmptyState icon={InboxIcon} title="Select a conversation" body="Choose a conversation from the list to view messages." />
        )}
      </div>
    </AppShell>
  );
}

function ConversationDetail({ conversationId }: { conversationId: string }) {
  const { orgId } = useCurrentOrg();
  const { user } = useAuth();
  const qc = useQueryClient();
  const [mode, setMode] = useState<"reply" | "note">("reply");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [draftLoading, setDraftLoading] = useState(false);
  const [draftInteractionId, setDraftInteractionId] = useState<string | null>(null);
  const [draftMeta, setDraftMeta] = useState<{ confidence?: number; sources?: number } | null>(null);
  const [originalDraft, setOriginalDraft] = useState<string>("");
  const scrollRef = useRef<HTMLDivElement>(null);

  const runGenerate = useServerFn(generateReply);
  const runTransform = useServerFn(transformText);
  const runSetMode = useServerFn(setConversationMode);
  const runTakeOver = useServerFn(takeOverConversation);
  const runReturnToAi = useServerFn(returnToAi);
  const runRecordOutcome = useServerFn(recordDraftOutcome);
  const runSendEmail = useServerFn(sendEmailReply);


  const { data: conv } = useQuery({
    queryKey: ["conv", conversationId],
    queryFn: async () => {
      const { data, error } = await supabase.from("conversations")
        .select("*, customers(id, full_name, email, phone, location, notes, company_id, companies(id, name, domain, industry))")
        .eq("id", conversationId).maybeSingle();
      if (error) throw error;
      // mark read
      if (data?.is_unread) {
        await supabase.from("conversations").update({ is_unread: false }).eq("id", conversationId);
        qc.invalidateQueries({ queryKey: ["inbox"] });
      }
      return data;
    },
  });

  const { data: messages } = useQuery({
    queryKey: ["messages", conversationId],
    queryFn: async () => {
      const { data } = await supabase.from("messages")
        .select("id, kind, body, is_internal, created_at, author_name, author_user_id, delivery_status, error_detail")
        .eq("conversation_id", conversationId).order("created_at", { ascending: true });
      return data ?? [];
    },
  });

  const { data: relatedTickets } = useQuery({
    queryKey: ["conv-tickets", conversationId],
    enabled: !!orgId,
    queryFn: async () => {
      const { data } = await supabase.from("tickets").select("id, number, title, status, priority")
        .eq("organization_id", orgId!).eq("conversation_id", conversationId);
      return data ?? [];
    },
  });

  const { data: convTags } = useQuery({
    queryKey: ["conv-tags", conversationId],
    enabled: !!orgId,
    queryFn: async () => {
      const { data } = await supabase.from("entity_tags")
        .select("id, tag_id, tags(id, name, color)")
        .eq("entity_type", "conversation").eq("entity_id", conversationId);
      return data ?? [];
    },
  });

  const { data: orgTags } = useQuery({
    queryKey: ["org-tags", orgId],
    enabled: !!orgId,
    queryFn: async () => {
      const { data } = await supabase.from("tags").select("id, name, color").eq("organization_id", orgId!).order("name");
      return data ?? [];
    },
  });

  const { data: orgMembers } = useQuery({
    queryKey: ["org-members-with-profiles", orgId],
    enabled: !!orgId,
    queryFn: async () => {
      const { data: mems } = await supabase.from("organization_members")
        .select("user_id, role").eq("organization_id", orgId!).eq("status", "active");
      const ids = (mems ?? []).map((m) => m.user_id);
      if (ids.length === 0) return [] as { user_id: string; role: string; full_name: string | null; email: string | null }[];
      const { data: profs } = await supabase.from("profiles").select("id, full_name, email").in("id", ids);
      const byId = new Map((profs ?? []).map((p) => [p.id, p]));
      return (mems ?? []).map((m) => ({ user_id: m.user_id, role: m.role, full_name: byId.get(m.user_id)?.full_name ?? null, email: byId.get(m.user_id)?.email ?? null }));
    },
  });

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  async function send() {
    if (!body.trim() || !conv || !user) return;
    setSending(true);
    try {
      await runSendEmail({ data: { conversationId, body: body.trim(), isInternal: mode === "note" } });

      if (mode === "reply" && draftInteractionId && orgId) {
        const edited = body.trim() !== originalDraft.trim();
        void runRecordOutcome({ data: { orgId, interactionId: draftInteractionId, conversationId, outcome: edited ? "edited" : "accepted" } }).catch(() => {});
      }
      setBody(""); setDraftInteractionId(null); setDraftMeta(null); setOriginalDraft("");
      qc.invalidateQueries({ queryKey: ["messages", conversationId] });
      qc.invalidateQueries({ queryKey: ["conv", conversationId] });
      qc.invalidateQueries({ queryKey: ["inbox"] });
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Failed to send");
    } finally { setSending(false); }
  }

  async function generateDraft() {
    if (!orgId || !conv) return;
    setDraftLoading(true);
    try {
      const res = await runGenerate({ data: { conversationId } }) as unknown as { reply: string; confidence?: number; sources?: unknown[]; interactionId?: string };
      setBody(res.reply);
      setOriginalDraft(res.reply);
      setDraftInteractionId(res.interactionId ?? null);
      setDraftMeta({ confidence: res.confidence, sources: res.sources?.length });
      setMode("reply");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to generate draft");
    } finally { setDraftLoading(false); }
  }

  async function transform(action: "improve" | "shorter" | "friendlier" | "professional") {
    if (!body.trim() || !orgId) return;
    setDraftLoading(true);
    try {
      const res = await runTransform({ data: { orgId, text: body, mode: action } }) as unknown as { text: string };
      setBody(res.text);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally { setDraftLoading(false); }
  }


  async function discardDraft() {
    if (draftInteractionId && orgId) {
      void runRecordOutcome({ data: { orgId, interactionId: draftInteractionId, conversationId, outcome: "discarded" } }).catch(() => {});
    }
    setBody(""); setDraftInteractionId(null); setDraftMeta(null); setOriginalDraft("");
  }


  async function updateConv(patch: Record<string, unknown>) {
    const { error } = await supabase.from("conversations").update(patch as never).eq("id", conversationId);
    if (error) { toast.error(error.message); return; }
    qc.invalidateQueries({ queryKey: ["conv", conversationId] });
    qc.invalidateQueries({ queryKey: ["inbox"] });
  }

  async function addTag(tagId: string) {
    if (!orgId || !conv) return;
    await supabase.from("entity_tags").insert({ organization_id: orgId, tag_id: tagId, entity_type: "conversation", entity_id: conversationId });
    qc.invalidateQueries({ queryKey: ["conv-tags", conversationId] });
  }
  async function removeTag(id: string) {
    await supabase.from("entity_tags").delete().eq("id", id);
    qc.invalidateQueries({ queryKey: ["conv-tags", conversationId] });
  }
  async function createTagInline(name: string) {
    if (!orgId || !name.trim()) return;
    const { data, error } = await supabase.from("tags").insert({ organization_id: orgId, name: name.trim() }).select("id").maybeSingle();
    if (error || !data) return toast.error(error?.message ?? "Failed to create tag");
    await addTag(data.id);
    qc.invalidateQueries({ queryKey: ["org-tags", orgId] });
  }

  const memberOptions = useMemo(() => (orgMembers ?? []).map((m) => ({ id: m.user_id, name: m.full_name ?? m.email ?? "?" })), [orgMembers]);

  if (!conv) return <div className="flex-1 flex items-center justify-center"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>;
  const customer = conv.customers as null | { id: string; full_name: string; email: string | null; phone: string | null; location: string | null; notes: string | null; company_id: string | null; companies: null | { id: string; name: string; domain: string | null; industry: string | null } };

  return (
    <>
      {/* Middle: messages + composer */}
      <div className="flex-1 min-w-0 flex flex-col border-r border-border">
        <div className="h-14 shrink-0 border-b border-border px-4 flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <div className="text-[13px] font-medium truncate">{conv.subject ?? "(no subject)"}</div>
            <div className="text-[11px] text-muted-foreground">{customer?.full_name} · {customer?.email}</div>
          </div>
          <Select value={conv.status} onValueChange={(v) => updateConv({ status: v })}>
            <SelectTrigger className="h-7 w-32 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              {["open","pending","snoozed","resolved","closed"].map((s) => <SelectItem key={s} value={s} className="text-xs capitalize">{s}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={conv.priority} onValueChange={(v) => updateConv({ priority: v })}>
            <SelectTrigger className="h-7 w-24 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              {["low","normal","high","urgent"].map((s) => <SelectItem key={s} value={s} className="text-xs capitalize">{s}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={conv.ai_mode ?? "human_only"} onValueChange={async (v) => {
            try { await runSetMode({ data: { conversationId, mode: v as "human_only" | "copilot" | "ai_first" | "fully_automated" } }); qc.invalidateQueries({ queryKey: ["conv", conversationId] }); }
            catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); }
          }}>
            <SelectTrigger className="h-7 w-32 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="human_only" className="text-xs">Human only</SelectItem>
              <SelectItem value="copilot" className="text-xs">Copilot</SelectItem>
              <SelectItem value="ai_first" className="text-xs">AI-first</SelectItem>
              <SelectItem value="fully_automated" className="text-xs">Automated</SelectItem>
            </SelectContent>
          </Select>
          <Button size="sm" variant="ghost" onClick={() => updateConv({ status: conv.status === "closed" ? "open" : "closed" })}>
            {conv.status === "closed" ? <ArchiveX className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
          </Button>
        </div>

        {conv.ai_mode && conv.ai_mode !== "human_only" && !conv.ai_paused && (
          <div className="px-4 py-2 border-b border-border bg-primary/5 flex items-center gap-2 text-xs">
            <Sparkles className="h-3.5 w-3.5 text-primary" />
            <span>AI is handling this conversation ({conv.ai_mode.replace("_", " ")}).</span>
            <Button size="sm" variant="outline" className="ml-auto h-6 gap-1"
              onClick={async () => { try { await runTakeOver({ data: { conversationId } }); qc.invalidateQueries({ queryKey: ["conv", conversationId] }); toast.success("You've taken over"); } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); } }}>
              <Hand className="h-3 w-3" /> Take over
            </Button>
          </div>
        )}
        {conv.ai_paused && conv.ai_mode && conv.ai_mode !== "human_only" && (
          <div className="px-4 py-2 border-b border-border bg-warning/5 flex items-center gap-2 text-xs">
            <Hand className="h-3.5 w-3.5 text-warning" />
            <span>Human has taken over. AI is paused.</span>
            <Button size="sm" variant="outline" className="ml-auto h-6 gap-1"
              onClick={async () => { try { await runReturnToAi({ data: { conversationId } }); qc.invalidateQueries({ queryKey: ["conv", conversationId] }); toast.success("Returned to AI"); } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); } }}>
              <Sparkles className="h-3 w-3" /> Return to AI
            </Button>
          </div>
        )}

        <div ref={scrollRef} className="flex-1 overflow-y-auto p-6 space-y-4">
          {(messages ?? []).length === 0 && <div className="text-center text-xs text-muted-foreground py-8">No messages yet.</div>}
          {(messages ?? []).map((m) => (
            <MessageRow key={m.id} m={m} />
          ))}
        </div>

        <div className="border-t border-border p-3">
          <div className="flex items-center gap-1 mb-2">
            <button onClick={() => setMode("reply")} className={`px-3 py-1 rounded text-xs flex items-center gap-1 ${mode === "reply" ? "bg-primary/15 text-primary" : "text-muted-foreground hover:bg-accent/40"}`}><MessageSquare className="h-3 w-3" /> Reply</button>
            <button onClick={() => setMode("note")} className={`px-3 py-1 rounded text-xs flex items-center gap-1 ${mode === "note" ? "bg-warning/20 text-warning" : "text-muted-foreground hover:bg-accent/40"}`}><StickyNote className="h-3 w-3" /> Internal note</button>
            <div className="ml-auto flex items-center gap-1">
              {mode === "reply" && (
                <>
                  <Button size="sm" variant="ghost" className="h-7 gap-1 text-xs" onClick={generateDraft} disabled={draftLoading}>
                    {draftLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3 text-primary" />} Draft with AI
                  </Button>
                  {body.trim() && (
                    <>
                      <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={draftLoading} onClick={() => transform("improve")}><Wand2 className="h-3 w-3" /></Button>
                      <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={draftLoading} onClick={() => transform("shorter")}>Shorten</Button>
                      <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={draftLoading} onClick={() => transform("friendlier")}>Friendlier</Button>
                      <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={draftLoading} onClick={() => transform("professional")}>Formal</Button>
                    </>
                  )}
                </>
              )}
            </div>
          </div>
          {draftInteractionId && draftMeta && (
            <div className="text-[11px] px-2 py-1 mb-2 bg-primary/5 border border-primary/20 rounded flex items-center gap-2">
              <Sparkles className="h-3 w-3 text-primary" />
              <span>AI draft · confidence {((draftMeta.confidence ?? 0) * 100).toFixed(0)}%{draftMeta.sources ? ` · ${draftMeta.sources} sources` : ""}</span>
              <button className="ml-auto text-muted-foreground hover:text-foreground" onClick={discardDraft}>Discard</button>
            </div>
          )}
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (!sending) void send(); }
            }}
            placeholder={mode === "reply" ? "Reply to customer… (⌘⏎ to send)" : "Add an internal note… (⌘⏎ to send)"}
            className={`min-h-[92px] text-sm ${mode === "note" ? "bg-warning/5 border-warning/30" : ""}`}
          />
          <div className="flex items-center justify-between mt-2">
            <div className="text-[11px] text-muted-foreground">{mode === "note" ? "Only your team can see this." : "Sends to the customer."}</div>
            <Button size="sm" onClick={send} disabled={sending || !body.trim()} className="gap-1">
              {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              {mode === "reply" ? "Send reply" : "Add note"}
            </Button>
          </div>
        </div>

      </div>

      {/* Right rail */}
      <aside className="w-[320px] shrink-0 overflow-y-auto p-4 space-y-4">
        <div className="rounded-xl border border-border bg-surface p-4">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-full bg-gradient-to-br from-chart-4 to-primary flex items-center justify-center text-[13px] font-semibold text-primary-foreground">{initialsOf(customer?.full_name)}</div>
            <div className="min-w-0">
              <div className="text-sm font-medium truncate">{customer?.full_name ?? "Unknown"}</div>
              <div className="text-xs text-muted-foreground truncate">{customer?.email}</div>
            </div>
          </div>
          <dl className="mt-4 text-xs space-y-1.5">
            {customer?.phone && <div className="flex justify-between"><dt className="text-muted-foreground">Phone</dt><dd>{customer.phone}</dd></div>}
            {customer?.location && <div className="flex justify-between"><dt className="text-muted-foreground">Location</dt><dd>{customer.location}</dd></div>}
            {customer?.companies && <div className="flex justify-between"><dt className="text-muted-foreground">Company</dt><dd>{customer.companies.name}</dd></div>}
          </dl>
        </div>

        <div className="rounded-xl border border-border bg-surface p-4">
          <div className="text-[11px] uppercase tracking-wider text-muted-foreground mb-2 flex items-center gap-1"><User className="h-3 w-3" /> Assignment</div>
          <Select value={conv.assigned_user_id ?? "unassigned"} onValueChange={(v) => updateConv({ assigned_user_id: v === "unassigned" ? null : v })}>
            <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Unassigned" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="unassigned" className="text-xs">Unassigned</SelectItem>
              {memberOptions.map((m) => <SelectItem key={m.id} value={m.id} className="text-xs">{m.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        <div className="rounded-xl border border-border bg-surface p-4">
          <div className="text-[11px] uppercase tracking-wider text-muted-foreground mb-2 flex items-center gap-1"><TagIcon className="h-3 w-3" /> Tags</div>
          <div className="flex flex-wrap gap-1.5 mb-2">
            {(convTags ?? []).map((t) => {
              const tag = t.tags as { id: string; name: string; color: string | null } | null;
              if (!tag) return null;
              return (
                <span key={t.id} className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded" style={{ background: `${tag.color ?? "#6366F1"}22`, color: tag.color ?? "#6366F1" }}>
                  {tag.name}
                  <button onClick={() => removeTag(t.id)}><X className="h-2.5 w-2.5" /></button>
                </span>
              );
            })}
          </div>
          <TagPicker orgTags={orgTags ?? []} onPick={addTag} onCreate={createTagInline} usedIds={new Set((convTags ?? []).map((t) => t.tag_id))} />
        </div>

        <div className="rounded-xl border border-border bg-surface p-4">
          <div className="text-[11px] uppercase tracking-wider text-muted-foreground mb-2">Linked tickets</div>
          {(relatedTickets ?? []).length === 0 ? (
            <>
              <div className="text-xs text-muted-foreground mb-2">No tickets linked.</div>
              <CreateTicketButton conversationId={conversationId} customerId={customer?.id ?? null} companyId={customer?.company_id ?? null} />
            </>
          ) : (
            <div className="space-y-1.5">
              {relatedTickets!.map((t) => (
                <div key={t.id} className="text-xs flex items-center gap-2">
                  <span className="text-muted-foreground">#{t.number}</span>
                  <span className="truncate">{t.title}</span>
                  <span className="ml-auto capitalize text-muted-foreground">{t.status}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>
    </>
  );
}

function MessageRow({ m }: { m: { id: string; kind: string; body: string; is_internal: boolean; created_at: string; author_name: string | null; delivery_status?: string | null; error_detail?: string | null } }) {
  if (m.is_internal || m.kind === "note") {
    return (
      <div className="rounded-lg border border-warning/30 bg-warning/5 p-3">
        <div className="text-[10px] uppercase tracking-wider text-warning mb-1">Internal note · {relativeTime(m.created_at)}</div>
        <div className="text-sm whitespace-pre-wrap">{m.body}</div>
      </div>
    );
  }
  const isCustomer = m.kind === "customer";
  const failed = m.delivery_status === "failed";
  const pending = m.delivery_status === "queued" || m.delivery_status === "pending";
  return (
    <div className={`flex ${isCustomer ? "" : "justify-end"}`}>
      <div className={`max-w-[75%] rounded-lg p-3 ${isCustomer ? "bg-surface border border-border" : failed ? "bg-destructive/10 border border-destructive/30 text-foreground" : "bg-primary text-primary-foreground"}`}>
        <div className={`text-[10px] uppercase tracking-wider mb-1 ${isCustomer ? "text-muted-foreground" : failed ? "text-destructive" : "text-primary-foreground/70"}`}>
          {m.kind === "ai" ? "AI" : isCustomer ? "Customer" : m.author_name ?? "You"} · {relativeTime(m.created_at)}
          {pending && " · sending…"}
          {failed && " · failed"}
        </div>
        <div className="text-sm whitespace-pre-wrap">{m.body}</div>
        {failed && m.error_detail && <div className="mt-1.5 text-[11px] text-destructive/80">{m.error_detail}</div>}
      </div>
    </div>
  );
}

function TagPicker({ orgTags, onPick, onCreate, usedIds }: { orgTags: { id: string; name: string; color: string | null }[]; onPick: (id: string) => void; onCreate: (name: string) => void; usedIds: Set<string> }) {
  const [v, setV] = useState("");
  const available = orgTags.filter((t) => !usedIds.has(t.id) && t.name.toLowerCase().includes(v.toLowerCase()));
  return (
    <div>
      <Input value={v} onChange={(e) => setV(e.target.value)} placeholder="Add tag…" className="h-7 text-xs" onKeyDown={(e) => {
        if (e.key === "Enter" && v.trim()) { e.preventDefault(); const exact = orgTags.find((t) => t.name.toLowerCase() === v.toLowerCase()); if (exact) onPick(exact.id); else onCreate(v); setV(""); }
      }} />
      {v && available.length > 0 && (
        <div className="mt-1 space-y-0.5">
          {available.slice(0, 5).map((t) => (
            <button key={t.id} onClick={() => { onPick(t.id); setV(""); }} className="w-full text-left text-xs px-2 py-1 rounded hover:bg-accent/40">
              {t.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function CreateTicketButton({ conversationId, customerId, companyId }: { conversationId: string; customerId: string | null; companyId: string | null }) {
  const { orgId } = useCurrentOrg();
  const { user } = useAuth();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  async function create() {
    if (!orgId || !user) return;
    setBusy(true);
    const { data: convData } = await supabase.from("conversations").select("subject, last_message_preview").eq("id", conversationId).maybeSingle();
    const { error } = await supabase.from("tickets").insert({
      organization_id: orgId, title: convData?.subject ?? "New ticket", description: convData?.last_message_preview,
      customer_id: customerId, company_id: companyId, conversation_id: conversationId, created_by: user.id,
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Ticket created");
    qc.invalidateQueries({ queryKey: ["conv-tickets", conversationId] });
  }
  return <Button size="sm" variant="outline" onClick={create} disabled={busy}>{busy ? "Creating…" : "Create ticket"}</Button>;
}
