import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { SidebarShell } from "@/components/workspace/SidebarShell";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
import {
  type PlanTier,
  PLAN_LABELS,
  PLAN_LIMITS,
  TOPUP_PACKS,
  type BillingInterval,
} from "@/lib/plans";
import { getUserPlanAndLimits } from "@/lib/workspace-access";
import { useCredits } from "@/hooks/useCredits";

export const Route = createFileRoute("/pricing")({
  head: () => ({
    meta: [
      { title: "Pricing — Syncd" },
      {
        name: "description",
        content:
          "Priced like a tool, not a tax. Start free. Upgrade when Syncd is doing the writing you used to dread.",
      },
      { property: "og:title", content: "Pricing — Syncd" },
      {
        property: "og:description",
        content: "Start free. Upgrade when Syncd is doing the writing you used to dread.",
      },
    ],
  }),
  component: PricingPage,
});

type TierId = "trial" | "studio" | "teams";

interface TierDef {
  id: TierId;
  name: string;
  monthly: number | null;
  annual: number | null;
  description: string;
  features: string[];
  cta: string;
  highlighted: boolean;
}

const tiers: TierDef[] = [
  {
    id: "trial",
    name: "Free",
    monthly: 0,
    annual: 0,
    description: "Try it — no card needed.",
    features: [
      "30 credits every month",
      "200 MB media storage",
      "Solo workspace",
      "Connect LinkedIn in 30 seconds",
    ],
    cta: "Start drafting free",
    highlighted: false,
  },
  {
    id: "studio",
    name: "Studio",
    monthly: 12,
    annual: 115,
    description: "For creators who post weekly.",
    features: [
      "150 credits every month",
      "Voice map — calibrate it from your own posts",
      "Scheduling — queue posts for the perfect moment",
      "Priority generation — no waiting in line",
      "5 GB media storage",
    ],
    cta: "Start with Studio",
    highlighted: true,
  },
  {
    id: "teams",
    name: "Teams",
    monthly: 15,
    annual: 144,
    description: "For teams who ship together.",
    features: [
      "350 credits per seat, pooled across the team",
      "Shared draft library — everyone drafts in one place",
      "Review before publish — nothing goes live unvetted",
      "Consistent voice for every teammate",
      "20 GB media storage",
    ],
    cta: "Get Teams",
    highlighted: false,
  },
];

function PricingPage() {
  const { user } = useAuth();
  const credits = useCredits();
  const [subPlan, setSubPlan] = useState<PlanTier | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [, setInitialLoading] = useState(true);
  const [loadingPlan, setLoadingPlan] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [interval, setInterval] = useState<BillingInterval>("month");
  const canPurchaseTopups =
    !!user && !isAdmin && (subPlan === "studio" || subPlan === "teams");

  useEffect(() => {
    if (!user) {
      setInitialLoading(false);
      return;
    }

    let cancelled = false;
    (async () => {
      const { plan, isAdmin: userIsAdmin } = await getUserPlanAndLimits(user.id);

      if (cancelled) return;

      setSubPlan(plan);
      setIsAdmin(userIsAdmin);
      setInitialLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [user]);

  async function startCheckout(planKey: string) {
    setError(null);
    if (!user) {
      window.location.href = `/login?redirect=/pricing`;
      return;
    }
    setLoadingPlan(planKey);
    const { data: sess } = await supabase.auth.getSession();
    const token = sess.session?.access_token;
    if (!token) {
      setError("Session expired — please sign in again.");
      setLoadingPlan(null);
      return;
    }
    const resp = await fetch("/api/polar/checkout", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ plan: planKey }),
    });
    const data = (await resp.json().catch(() => ({}))) as {
      url?: string;
      error?: string;
    };
    if (!resp.ok || !data.url) {
      setError(data.error ?? "Failed to start checkout.");
      setLoadingPlan(null);
      return;
    }
    window.location.href = data.url;
  }

  return (
    <SidebarShell mobileTitle="Pricing">
      <main className="h-full overflow-y-auto">
        <div className="max-w-6xl mx-auto px-6 pt-8 md:pt-12 pb-16">
          <div className="text-center max-w-2xl mx-auto">
            <p className="text-[11px] font-mono text-muted-foreground uppercase tracking-[0.15em] mb-4">
              Pricing
            </p>
            <h1 className="text-4xl md:text-5xl tracking-[-0.02em] font-semibold leading-[1.05] text-balance">
              Priced like a tool, not a tax.
            </h1>
            <p className="mt-4 text-[16px] text-muted-foreground">
              Start free. Upgrade when Syncd is doing the writing you used to dread.
            </p>

            <div
              role="group"
              aria-label="Billing interval"
              className="mt-7 inline-flex items-center gap-1 p-1 rounded-full border border-border bg-card text-[12px] font-mono"
            >
              <button
                type="button"
                onClick={() => setInterval("month")}
                aria-pressed={interval === "month"}
                className={`px-3 h-7 rounded-full transition-colors ${
                  interval === "month" ? "bg-ink text-surface" : "text-muted-foreground"
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setInterval("year")}
                aria-pressed={interval === "year"}
                className={`px-3 h-7 rounded-full transition-colors ${
                  interval === "year" ? "bg-ink text-surface" : "text-muted-foreground"
                }`}
              >
                Yearly <span className="opacity-60">· save ~20%</span>
              </button>
            </div>

            {user && subPlan && !credits.isLoading && (
              <div className="mt-6 mx-auto max-w-3xl rounded-xl border border-border bg-card p-4 text-left text-[13px] sm:px-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-ink">{PLAN_LABELS[subPlan]} plan</span>
                      <span className="rounded-full border border-accent-cyan/30 bg-accent-cyan/10 px-2 py-0.5 text-[10px] font-mono uppercase tracking-wider text-accent-cyan">
                        Current plan
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted-foreground">
                      <span>
                        {isAdmin
                          ? "Unlimited credits"
                          : `${credits.subscriptionCredits} of ${PLAN_LIMITS[subPlan].monthlyCredits} monthly credits`}
                      </span>
                      {!isAdmin && credits.topupCredits > 0 && (
                        <span>{credits.topupCredits} top-up credits</span>
                      )}
                    </div>
                  </div>
                  <Link
                    to="/settings"
                    search={{
                      linkedin_connected: undefined,
                      linkedin_error: undefined,
                      billing: undefined,
                      tab: "billing",
                    }}
                    className="inline-flex h-9 shrink-0 items-center justify-center rounded-md border border-border px-3 text-[12px] font-medium text-accent-cyan transition-colors hover:bg-accent-cyan/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan"
                  >
                    Manage billing <span aria-hidden="true" className="ml-1">→</span>
                  </Link>
                </div>
              </div>
            )}

            {error && (
              <div role="alert" className="mt-4 inline-block px-3 py-1.5 rounded-md bg-destructive/5 border border-destructive/20 text-destructive text-[13px]">
                {error}
              </div>
            )}
          </div>

          <section
            aria-label="Compare plans"
            className="mt-12 grid grid-cols-1 gap-4 md:grid-cols-3 md:items-stretch"
          >
            {tiers.map((t) => {
              const isCurrentPlan = subPlan === t.id;
              const showAdminAccess = isAdmin && t.id === "teams";
              const isActive = isCurrentPlan || showAdminAccess;
              const priceNum = interval === "year" ? t.annual : t.monthly;
              const priceLabel =
                t.id === "trial" ? "Free" : priceNum == null ? "—" : `$${priceNum}`;
              const cadence =
                t.id === "trial"
                  ? "forever"
                  : t.id === "teams"
                    ? interval === "year"
                      ? "/ seat / year"
                      : "/ seat / month"
                    : interval === "year"
                      ? "per year"
                      : "per month";
              const planKey =
                t.id === "studio"
                  ? interval === "year"
                    ? "studio_annual"
                    : "studio_monthly"
                  : t.id === "teams"
                    ? interval === "year"
                      ? "teams_annual"
                      : "teams_monthly"
                    : "";

              return (
                <div
                  key={t.id}
                  className={`relative flex h-full flex-col gap-6 p-6 md:p-7 rounded-xl border transition-colors ${
                    t.highlighted
                      ? "bg-ink text-surface border-ink shadow-pop ring-1 ring-accent-cyan/50"
                      : isActive
                        ? "bg-card text-ink border-accent-cyan/40 ring-1 ring-accent-cyan/30"
                        : "bg-card text-ink border-border hover:border-accent-cyan/40"
                  }`}
                >
                  {t.highlighted && (
                    <div className="absolute -top-2.5 left-1/2 -translate-x-1/2 rounded-full border border-accent-cyan/40 bg-background px-2.5 py-0.5 text-[10px] font-mono uppercase tracking-[0.12em] text-accent-cyan">
                      Most popular
                    </div>
                  )}
                  <div>
                    <div className="flex items-center justify-between">
                      <h3 className="text-[15px] font-semibold tracking-tight">{t.name}</h3>
                      {isActive && (
                        <span
                          className={`text-[10px] font-mono uppercase tracking-wider px-2 py-1 rounded border ${
                            t.highlighted
                              ? "bg-accent-cyan/15 border-accent-cyan/30 text-accent-cyan"
                              : "bg-accent-cyan/10 border-accent-cyan/30 text-accent-cyan"
                          }`}
                        >
                          {isAdmin && t.id === "teams" ? "Admin Access" : "Current Plan"}
                        </span>
                      )}
                    </div>
                    <div className="mt-4 flex flex-wrap items-baseline gap-x-2 gap-y-1">
                      <span className="text-4xl font-semibold tracking-[-0.03em] tabular-nums">
                        {priceLabel}
                      </span>
                      <span
                        className={`text-[13px] ${
                          t.highlighted ? "text-surface/60" : "text-muted-foreground"
                        }`}
                      >
                        {cadence}
                      </span>
                    </div>
                    {t.id === "teams" && (
                      <p
                        className={`mt-2 text-[11px] font-mono ${
                          t.highlighted ? "text-surface/70" : "text-muted-foreground"
                        }`}
                      >
                        2-seat minimum. {" "}
                        {interval === "year" ? "$288 billed yearly" : "$30 billed monthly"}
                      </p>
                    )}
                    <p
                      className={`mt-3 text-[13px] ${
                        t.highlighted ? "text-surface/70" : "text-muted-foreground"
                      }`}
                    >
                      {t.description}
                    </p>
                  </div>

                  <ul className="space-y-2.5 text-[13px]">
                    {t.features.map((f) => (
                      <li key={f} className="flex items-start gap-2.5">
                        <span
                          className={`mt-1.5 size-1 rounded-full shrink-0 ${
                            t.highlighted ? "bg-surface/60" : "bg-ink/40"
                          }`}
                        />
                        <span className={t.highlighted ? "text-surface/85" : "text-ink/80"}>
                          {f}
                        </span>
                      </li>
                    ))}
                  </ul>

                  {t.id === "trial" ? (
                    <Link
                      to="/app"
                      aria-disabled={isActive}
                      tabIndex={isActive ? -1 : undefined}
                      onClick={(event) => {
                        if (isActive) event.preventDefault();
                      }}
                      className={`mt-auto inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-md text-[13px] font-medium transition-colors ${
                        isActive ? "opacity-50 cursor-default pointer-events-none" : ""
                      } ${
                        t.highlighted
                          ? "bg-surface text-ink hover:bg-surface/90"
                          : "bg-ink text-surface hover:bg-ink/90"
                      }`}
                    >
                      {isActive ? "Already active" : t.cta}
                      {!isActive && <span aria-hidden>→</span>}
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={() => startCheckout(planKey)}
                      disabled={loadingPlan !== null || isActive || (isAdmin && t.id !== "teams")}
                      className={`mt-auto inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-md text-[13px] font-medium transition-colors disabled:opacity-50 ${
                        t.highlighted
                          ? "bg-surface text-ink hover:bg-surface/90"
                          : "bg-ink text-surface hover:bg-ink/90"
                      }`}
                    >
                      {loadingPlan === planKey
                        ? "Redirecting…"
                        : isActive
                          ? "Already active"
                          : isAdmin
                            ? "Included"
                            : t.cta}
                      {!isActive && !isAdmin && <span aria-hidden>→</span>}
                    </button>
                  )}
                </div>
              );
            })}
          </section>

          <p className="mt-8 text-center text-[13px] text-muted-foreground">
            Free forever for solo drafts. Pay only when you need scheduling, voice matching, or a
            team to draft alongside you.
          </p>

          {/* Trust & FAQ */}
          <section className="mt-14 max-w-2xl mx-auto">
            <h2 className="text-[11px] font-mono text-muted-foreground uppercase tracking-[0.15em] mb-6 text-center">
              Good to know
            </h2>
            <div className="divide-y divide-border border border-border rounded-xl overflow-hidden">
              {(
                [
                  [
                    "What happens if a generation fails?",
                    "If any AI generation fails or encounters an error, your credit is immediately restored to your workspace balance — automatically, no need to contact support.",
                  ],
                  [
                    "How do pooled credits work for Teams?",
                    "Your workspace has one shared credit pool. Any team member spending a credit draws from that pool. Buy more seats, get more pooled credits (350 per seat).",
                  ],
                  [
                    "Do top-up credits expire?",
                    "No. Top-up credits never expire and roll over month to month indefinitely. Subscription credits reset monthly.",
                  ],
                  [
                    "Can I own multiple workspaces?",
                    "Each account owns one workspace. You can join teammates' workspaces as a member on the Teams plan — your own workspace stays separate.",
                  ],
                ] as [string, string][]
              ).map(([q, a]) => (
                <details key={q} className="group px-5 py-4 cursor-pointer">
                  <summary className="flex items-center justify-between text-[13px] font-medium text-ink list-none select-none">
                    {q}
                    <span className="ml-4 shrink-0 text-muted-foreground text-[16px] leading-none group-open:rotate-45 transition-transform">
                      +
                    </span>
                  </summary>
                  <p className="mt-2.5 text-[13px] text-muted-foreground leading-relaxed">{a}</p>
                </details>
              ))}
            </div>
          </section>

          <section className="mt-16">
            <div className="text-center max-w-xl mx-auto">
              <p className="text-[11px] font-mono text-muted-foreground uppercase tracking-[0.15em] mb-2">
                Top-ups
              </p>
              <h2 className="text-2xl md:text-3xl font-semibold tracking-[-0.02em]">
                Need more credits this month?
              </h2>
              <p className="mt-2 text-[14px] text-muted-foreground">
                One-time packs never expire. Available with Studio and Teams.
              </p>
            </div>
            <div className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-3xl mx-auto">
              {TOPUP_PACKS.map((pack) => (
                <button
                  key={pack.key}
                  type="button"
                  disabled={loadingPlan !== null || (!!user && !canPurchaseTopups)}
                  onClick={() => startCheckout(pack.key)}
                  className="flex flex-col items-start gap-2 p-5 rounded-xl border border-border bg-card hover:border-accent-cyan/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan transition-colors text-left disabled:opacity-50"
                >
                  <span className="text-[10px] font-mono uppercase tracking-[0.12em] text-muted-foreground">
                    {pack.credits} credits
                  </span>
                  <span className="text-2xl font-semibold tracking-[-0.02em]">
                    ${pack.priceUsd}
                  </span>
                  <span className="text-[12px] text-accent-cyan">
                    {loadingPlan === pack.key
                      ? "Redirecting…"
                      : !user
                        ? "Sign in to buy →"
                        : canPurchaseTopups
                          ? "Buy pack →"
                          : isAdmin
                            ? "Admin account"
                            : "Upgrade to buy"}
                  </span>
                </button>
              ))}
            </div>
          </section>

          <p className="mt-12 text-center text-[12px] font-mono text-muted-foreground">
            Cancel anytime · Top-up credits never expire · Failed generations refund automatically
          </p>
        </div>
      </main>
    </SidebarShell>
  );
}
