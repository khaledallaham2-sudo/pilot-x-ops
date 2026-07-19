import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { KNOWLEDGE, KNOWLEDGE_GAPS } from "@/lib/mock-data";
import { Plus, FileText, Globe, HelpCircle, Book } from "lucide-react";

export const Route = createFileRoute("/app/knowledge")({
  head: () => ({ meta: [{ title: "Knowledge — OpsPilot" }] }),
  component: Knowledge,
});

const TYPE_ICON: Record<string, any> = { Article: FileText, "Web Crawl": Globe, PDF: Book, FAQ: HelpCircle };
const STATUS: Record<string, string> = { Published: "bg-success/15 text-success", Draft: "bg-muted text-muted-foreground", Synced: "bg-info/15 text-info" };

function Knowledge() {
  return (
    <AppShell title="Knowledge" subtitle="47 sources · 6h ago last sync"
      actions={<Button size="sm" className="gap-1"><Plus className="h-3.5 w-3.5" /> Add source</Button>}>
      <div className="p-6 max-w-[1600px] space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { l: "Total sources", v: "47" },
            { l: "Published articles", v: "128" },
            { l: "AI coverage", v: "82%" },
            { l: "Knowledge gaps", v: "12" },
          ].map((k) => (
            <div key={k.l} className="rounded-xl border border-border bg-surface p-4">
              <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{k.l}</div>
              <div className="mt-1 font-display text-2xl font-semibold">{k.v}</div>
            </div>
          ))}
        </div>

        <div className="grid lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 rounded-xl border border-border bg-surface">
            <div className="p-4 border-b border-border flex items-center justify-between">
              <div className="text-sm font-medium">Sources</div>
              <div className="flex gap-1 text-xs">{["All", "Articles", "Web", "Documents", "FAQ"].map((t, i) => <button key={t} className={`px-2 py-1 rounded ${i === 0 ? "bg-accent" : "text-muted-foreground hover:bg-accent/60"}`}>{t}</button>)}</div>
            </div>
            <table className="w-full text-sm">
              <tbody>
                {KNOWLEDGE.map((k) => {
                  const Icon = TYPE_ICON[k.type] || FileText;
                  return (
                    <tr key={k.id} className="border-t border-border hover:bg-accent/30 cursor-pointer">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <Icon className="h-4 w-4 text-muted-foreground" />
                          <div>
                            <div className="text-[13px]">{k.title}</div>
                            <div className="text-[11px] text-muted-foreground">{k.collection} · {k.type}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-[12px] text-muted-foreground">{k.uses} uses</td>
                      <td className="px-4 py-3"><span className={`text-[11px] px-2 py-0.5 rounded ${STATUS[k.status]}`}>{k.status}</span></td>
                      <td className="px-4 py-3 text-[12px] text-muted-foreground">{k.updated}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="rounded-xl border border-border bg-surface p-4">
            <div className="text-sm font-medium">Knowledge gaps</div>
            <div className="text-xs text-muted-foreground mb-4">Questions AI couldn't answer</div>
            <div className="space-y-3">
              {KNOWLEDGE_GAPS.map((g, i) => (
                <div key={i} className="pb-3 border-b border-border last:border-0 last:pb-0">
                  <div className="text-[13px] leading-snug">{g.question}</div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>{g.frequency} asks · {g.lastAsked}</span>
                    <span className={`px-1.5 py-0.5 rounded ${g.status === "Open" ? "bg-warning/15 text-warning" : "bg-info/15 text-info"}`}>{g.status}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
