import { createFileRoute, Link, useSearch } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { useCurrentOrg } from "@/lib/auth";
import { toast } from "sonner";
import { useState } from "react";
import {
  getBillingOverview,
  createBillingCheckout,
  createBillingPortal,
} from "@/lib/billing/billing.functions";
import { Check, ExternalLink, Loader2 } from "lucide-react";
import { z } from "zod";

const search = z.object({ status: z.enum(["success", "canceled"]).optional() });

export const Route = createFileRoute("/app/settings/billing")({
  head: () => ({ meta: [{ title: "Billing — OpsPilot" }] }),
  validateSearch: (s) => search.parse(s),
  component: BillingPage,
});

type Interval = "month" | "year";

function BillingPage() {
  const { orgId, membership } = useCurrentOrg();
  const { status } = useSearch({ from: "/app/settings/billing" });
  const [interval, setInterval] = useState<Interval>("month");
  const [pending, setPending] = useState<string | null>(null);
  const qc = useQueryClient();

  const overview = useServerFn(getBillingOverview);
  const checkout = useServerFn(createBillingCheckout);
  const portal = useServerFn(createBillingPortal);

  const { data, isLoading } = useQuery({
    queryKey: ["billing-overview", orgId],
    queryFn: () => overview({ data: { organizationId: orgId! } }),
    enabled: !!orgId,
  });

  const startCheckout = useMutation({
    mutationFn: async (planCode: string) => {
      setPending(planCode);
      const origin = window.location.origin;
      return checkout({
        data: {
          organizationId: orgId!,
          planCode,
          interval,
          successUrl: `${origin}/app/settings/billing?status=success`,
          cancelUrl: `${origin}/app/settings/billing?status=canceled`,
        },
      });
    },
    onSuccess: (res) => {
      if (res.url) {
        window.location.href = res.url;
      } else {
        // Existing subscription was switched in place — no Checkout redirect.
        toast.success("Plan switch requested — it will apply once Stripe confirms.");
        qc.invalidateQueries({ queryKey: ["billing-overview", orgId] });
      }
    },
    onError: (e) => {
      toast.error(e instanceof Error ? e.message : "Failed to start checkout");
    },
    onSettled: () => {
      setPending(null);
    },
  });

  const openPortal = useMutation({
    mutationFn: async () => {
      return portal({
        data: {
          organizationId: orgId!,
          returnUrl: `${window.location.origin}/app/settings/billing`,
        },
      });
    },
    onSuccess: (res) => {
      if (res.url) window.location.href = res.url;
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed to open portal"),
  });

  const sub = data?.subscription;
  const currentPlan = data?.plans.find((p) => p.id === sub?.plan_id) ?? null;

  const isPrivileged = membership && ["owner", "admin"].includes(String(membership.role));

  return (
    <AppShell title="Billing">
      <div className="grid grid-cols-[240px_1fr] h-full">
        <aside className="border-r border-border p-3 overflow-y-auto text-[13px]">
          <Link to="/app/settings" className="block px-2.5 py-1.5 rounded-md text-muted-foreground hover:bg-accent/60">
            ← Settings
          </Link>
          <div className="mt-2 px-2.5 py-1.5 rounded-md bg-accent font-medium">Billing</div>
        </aside>

        <div className="p-6 max-w-5xl overflow-y-auto">
          <div className="flex items-baseline justify-between">
            <div>
              <h2 className="font-display text-2xl font-semibold tracking-tight">Billing</h2>
              <p className="text-sm text-muted-foreground mt-1">Manage your plan, seats, and invoices.</p>
            </div>
            {sub?.provider_environment === "sandbox" && (
              <span className="text-[11px] uppercase tracking-widest px-2 py-1 rounded bg-amber-500/10 text-amber-600 border border-amber-500/20">
                Test mode
              </span>
            )}
          </div>

          {status === "success" && (
            <div className="mt-4 rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3 text-sm text-emerald-700">
              Payment completed. Your plan will update in a few seconds.
            </div>
          )}
          {status === "canceled" && (
            <div className="mt-4 rounded-lg border border-border bg-surface p-3 text-sm text-muted-foreground">
              Checkout was canceled. No changes made.
            </div>
          )}

          {!isPrivileged && (
            <div className="mt-6 rounded-xl border border-border bg-surface p-5 text-sm text-muted-foreground">
              Only workspace owners or admins can manage billing.
            </div>
          )}

          {isPrivileged && (
            <>
              {/* Current plan card */}
              <div className="mt-6 rounded-xl border border-border bg-gradient-to-br from-primary/10 to-surface p-5">
                <div className="text-xs uppercase tracking-widest text-primary">Current plan</div>
                <div className="mt-1 font-display text-2xl font-semibold">
                  {isLoading ? "…" : currentPlan?.name ?? "No active plan"}
                </div>
                <div className="text-xs text-muted-foreground mt-1">
                  {sub
                    ? `Status: ${sub.status}${sub.current_period_end ? ` · Renews ${new Date(sub.current_period_end).toLocaleDateString()}` : ""}${sub.cancel_at_period_end ? " · Cancels at period end" : ""}`
                    : "Choose a plan below to get started."}
                </div>
                <div className="mt-4 flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!sub || openPortal.isPending}
                    onClick={() => openPortal.mutate()}
                  >
                    {openPortal.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ExternalLink className="w-3.5 h-3.5" />}
                    Manage subscription
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => qc.invalidateQueries({ queryKey: ["billing-overview", orgId] })}
                  >
                    Refresh
                  </Button>
                </div>
              </div>

              {/* Plans */}
              <div className="mt-8 flex items-center justify-between">
                <h3 className="font-display text-lg font-semibold">Plans</h3>
                <div className="inline-flex rounded-md border border-border p-0.5 text-xs">
                  {(["month", "year"] as const).map((i) => (
                    <button
                      key={i}
                      onClick={() => setInterval(i)}
                      className={`px-3 py-1 rounded ${interval === i ? "bg-accent font-medium" : "text-muted-foreground"}`}
                    >
                      {i === "month" ? "Monthly" : "Yearly"}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4">
                {(data?.plans ?? [])
                  .filter((p) => p.code !== "enterprise")
                  .map((plan) => {
                    const price = data?.prices.find(
                      (pr) => pr.plan_id === plan.id && pr.interval === interval,
                    );
                    const isCurrent = sub?.plan_id === plan.id;
                    const priceLabel = price?.unit_amount != null
                      ? `$${(price.unit_amount / 100).toLocaleString()}`
                      : "Contact sales";
                    return (
                      <div
                        key={plan.id}
                        className={`rounded-xl border p-5 bg-surface ${isCurrent ? "border-primary shadow-sm" : "border-border"}`}
                      >
                        <div className="flex items-start justify-between">
                          <div>
                            <div className="font-display text-lg font-semibold">{plan.name}</div>
                            <div className="text-xs text-muted-foreground mt-0.5">{plan.description}</div>
                          </div>
                          {isCurrent && (
                            <span className="text-[10px] uppercase tracking-widest px-2 py-0.5 rounded bg-primary/10 text-primary">
                              Current
                            </span>
                          )}
                        </div>
                        <div className="mt-4">
                          <span className="font-display text-3xl font-semibold">{priceLabel}</span>
                          {price?.unit_amount != null && (
                            <span className="text-sm text-muted-foreground">/{interval}</span>
                          )}
                        </div>
                        <Button
                          size="sm"
                          className="mt-4 w-full"
                          disabled={
                            !price?.provider_price_id ||
                            isCurrent ||
                            startCheckout.isPending ||
                            pending === plan.code
                          }
                          onClick={() => startCheckout.mutate(plan.code)}
                        >
                          {pending === plan.code ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : isCurrent ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              Current plan
                            </>
                          ) : !price?.provider_price_id ? (
                            "Not configured"
                          ) : sub ? (
                            "Switch plan"
                          ) : (
                            "Subscribe"
                          )}
                        </Button>
                      </div>
                    );
                  })}
              </div>

              <p className="mt-4 text-xs text-muted-foreground">
                Subscriptions are billed by Stripe. Entitlements update automatically once payment is confirmed via
                webhook.
              </p>
            </>
          )}
        </div>
      </div>
    </AppShell>
  );
}
