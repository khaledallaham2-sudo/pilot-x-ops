import { createFileRoute } from "@tanstack/react-router";
import { AppShell, EmptyState } from "@/components/app-shell";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useCurrentOrg } from "@/lib/auth";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { KeyRound, Plus, Copy, Trash2, Loader2, ShieldAlert } from "lucide-react";
import { relativeTime } from "@/lib/format";
import { API_SCOPES } from "@/lib/api-keys/scopes";
import {
  listApiKeys, createApiKey, revokeApiKey,
} from "@/lib/api-keys/api-keys.functions";

export const Route = createFileRoute("/app/settings/api-keys")({
  head: () => ({ meta: [{ title: "API Keys — OpsPilot" }] }),
  component: ApiKeysPage,
});

type ApiKeyRow = {
  id: string;
  name: string;
  key_prefix: string;
  key_hint: string;
  scopes: string[];
  status: "active" | "revoked";
  created_at: string;
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
};

export function ApiKeysPage() {
  const { orgId } = useCurrentOrg();
  const qc = useQueryClient();
  const listFn = useServerFn(listApiKeys);
  const createFn = useServerFn(createApiKey);
  const revokeFn = useServerFn(revokeApiKey);

  const [creating, setCreating] = useState(false);
  const [revealed, setRevealed] = useState<{ full_key: string; name: string } | null>(null);

  const q = useQuery({
    queryKey: ["api-keys", orgId],
    queryFn: () => listFn({ data: { organization_id: orgId! } }),
    enabled: !!orgId,
  });

  const keys: ApiKeyRow[] = (q.data as any)?.keys ?? [];
  const active = useMemo(() => keys.filter((k) => k.status === "active"), [keys]);

  const onRevoke = async (row: ApiKeyRow) => {
    if (!confirm(`Revoke "${row.name}"? Applications using this key will stop working immediately.`)) return;
    try {
      await revokeFn({ data: { organization_id: orgId!, id: row.id } });
      toast.success("API key revoked");
      qc.invalidateQueries({ queryKey: ["api-keys", orgId] });
    } catch (e: any) {
      toast.error(e?.message ?? "Failed to revoke");
    }
  };

  return (
    <AppShell
      title="API Keys"
      subtitle="Programmatic access to your OpsPilot workspace"
      actions={
        <Button size="sm" onClick={() => setCreating(true)} disabled={!orgId || active.length >= 50}>
          <Plus className="h-4 w-4 mr-1.5" /> New key
        </Button>
      }
    >
      <div className="max-w-5xl mx-auto p-6 space-y-6">
        <div className="rounded-lg border bg-muted/30 p-4 flex items-start gap-3 text-sm">
          <ShieldAlert className="h-4 w-4 mt-0.5 shrink-0 text-amber-500" />
          <div className="space-y-1">
            <div className="font-medium">Treat API keys like passwords</div>
            <div className="text-muted-foreground">
              The full key is shown only once at creation time. If it is lost, revoke it and create a new one. Keys grant access to the scopes you select — nothing more.
            </div>
          </div>
        </div>

        {q.isLoading ? (
          <div className="flex items-center justify-center py-16 text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin mr-2" /> Loading keys…
          </div>
        ) : keys.length === 0 ? (
          <EmptyState
            icon={KeyRound}
            title="No API keys yet"
            body="Create a key to give scripts, integrations, or your own backend access to OpsPilot."
            action={<Button size="sm" onClick={() => setCreating(true)}><Plus className="h-4 w-4 mr-1.5" /> New key</Button>}
          />
        ) : (
          <div className="rounded-lg border divide-y">
            {keys.map((k) => (
              <div key={k.id} className="p-4 flex items-center gap-4">
                <div className="p-2 rounded bg-muted"><KeyRound className="h-4 w-4" /></div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <div className="font-medium truncate">{k.name}</div>
                    {k.status === "revoked" && <Badge variant="outline" className="text-destructive border-destructive/40">Revoked</Badge>}
                    {k.expires_at && new Date(k.expires_at).getTime() < Date.now() && (
                      <Badge variant="outline">Expired</Badge>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground font-mono mt-0.5">
                    {k.key_prefix}…{k.key_hint}
                  </div>
                  <div className="text-xs text-muted-foreground mt-1">
                    {k.scopes.length} scope{k.scopes.length === 1 ? "" : "s"} · Created {relativeTime(k.created_at)}
                    {k.last_used_at ? ` · Last used ${relativeTime(k.last_used_at)}` : " · Never used"}
                    {k.expires_at ? ` · Expires ${new Date(k.expires_at).toLocaleDateString()}` : ""}
                  </div>
                </div>
                {k.status === "active" && (
                  <Button variant="ghost" size="icon" onClick={() => onRevoke(k)} title="Revoke">
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <CreateKeyDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={(fullKey, name) => {
          setCreating(false);
          setRevealed({ full_key: fullKey, name });
          qc.invalidateQueries({ queryKey: ["api-keys", orgId] });
        }}
        createFn={createFn}
        orgId={orgId}
      />

      <RevealDialog
        payload={revealed}
        onClose={() => setRevealed(null)}
      />
    </AppShell>
  );
}

function CreateKeyDialog({
  open, onOpenChange, onCreated, createFn, orgId,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onCreated: (fullKey: string, name: string) => void;
  createFn: ReturnType<typeof useServerFn<typeof createApiKey>>;
  orgId: string | null;
}) {
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<Set<string>>(new Set());
  const [expires, setExpires] = useState<string>(""); // yyyy-mm-dd
  const [busy, setBusy] = useState(false);

  const reset = () => { setName(""); setScopes(new Set()); setExpires(""); };

  const toggle = (id: string) => {
    setScopes((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const submit = async () => {
    if (!orgId) return;
    if (!name.trim()) { toast.error("Name is required"); return; }
    if (scopes.size === 0) { toast.error("Pick at least one scope"); return; }
    setBusy(true);
    try {
      const res = await createFn({ data: {
        organization_id: orgId,
        name: name.trim(),
        scopes: Array.from(scopes),
        expires_at: expires ? new Date(expires + "T23:59:59.999Z").toISOString() : null,
      } });
      const full = (res as any)?.full_key as string;
      onCreated(full, name.trim());
      reset();
    } catch (e: any) {
      toast.error(e?.message ?? "Failed to create key");
    } finally {
      setBusy(false);
    }
  };

  const grouped = useMemo(() => {
    const g: Record<string, typeof API_SCOPES[number][]> = {};
    for (const s of API_SCOPES) (g[s.group] ??= []).push(s);
    return g;
  }, []);

  return (
    <Dialog open={open} onOpenChange={(v) => { onOpenChange(v); if (!v) reset(); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Create API key</DialogTitle>
          <DialogDescription>
            Grant a script or integration scoped access. The full key value is shown only once after creation.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Zapier production" maxLength={80} />
          </div>

          <div className="space-y-2">
            <Label>Scopes</Label>
            <div className="rounded-md border divide-y max-h-[320px] overflow-y-auto">
              {Object.entries(grouped).map(([group, items]) => (
                <div key={group} className="p-3">
                  <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-2">{group}</div>
                  <div className="space-y-2">
                    {items.map((s) => (
                      <label key={s.id} className="flex items-start gap-2.5 text-sm cursor-pointer">
                        <Checkbox checked={scopes.has(s.id)} onCheckedChange={() => toggle(s.id)} />
                        <div className="min-w-0">
                          <div className="font-mono text-xs">{s.id}</div>
                          <div className="text-muted-foreground text-xs">{s.desc}</div>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Expires (optional)</Label>
            <Input type="date" value={expires} onChange={(e) => setExpires(e.target.value)}
              min={new Date(Date.now() + 24 * 3600 * 1000).toISOString().slice(0, 10)} />
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
          <Button onClick={submit} disabled={busy}>
            {busy && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />} Create key
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RevealDialog({ payload, onClose }: { payload: { full_key: string; name: string } | null; onClose: () => void }) {
  const copy = async () => {
    if (!payload) return;
    try {
      await navigator.clipboard.writeText(payload.full_key);
      toast.success("Copied to clipboard");
    } catch {
      toast.error("Copy failed");
    }
  };
  return (
    <Dialog open={!!payload} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Copy your API key</DialogTitle>
          <DialogDescription>
            This is the only time you'll see the full key for <strong>{payload?.name}</strong>. Store it somewhere safe.
          </DialogDescription>
        </DialogHeader>
        <div className="rounded-md border bg-muted/40 p-3 font-mono text-xs break-all select-all">
          {payload?.full_key}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={copy}><Copy className="h-3.5 w-3.5 mr-1.5" /> Copy</Button>
          <Button onClick={onClose}>I've saved it</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
