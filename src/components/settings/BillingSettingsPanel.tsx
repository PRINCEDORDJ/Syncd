import { useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { Section } from "./ui-primitives";
import { PlanTiers } from "./PlanTiers";
import {
  PLAN_LIMITS,
  PLAN_LABELS,
  TOPUP_PACKS,
  type CheckoutPlan,
  type PlanTier,
} from "@/lib/plans";

interface SubscriptionRow {
  plan: PlanTier;
  status: string;
  trial_end: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  polar_customer_id: string | null;
  seats: number;
}

interface Credits {
  subscription: number;
  topup: number;
  dailyUsed: number;
}

export function BillingSettingsPanel({
  user,
  effectivePlan,
  effectiveStatus,
  isAdmin,
  sub,
  credits,
  billingInterval,
  onIntervalChange,
}: {
  user: User;
  effectivePlan: PlanTier;
  effectiveStatus: string;
  isAdmin: boolean;
  sub: SubscriptionRow | null;
  credits: Credits | null;
  billingInterval: "month" | "year";
  onIntervalChange: (i: "month" | "year") => void;
}) {
  const [openingPortal, setOpeningPortal] = useState(false);
  const [billingMsg, setBillingMsg] = useState<string | null>(null);
  const [checkoutPlan, setCheckoutPlan] = useState<"studio" | "teams" | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [checkoutBusy, setCheckoutBusy] = useState<CheckoutPlan | null>(null);

  async function openBillingPortal() {
    setOpeningPortal(true);
    setBillingMsg(null);
    const { data: sess } = await supabase.auth.getSession();
    const token = sess.session?.access_token;
    if (!token) {
      setBillingMsg("Session expired — please sign in again.");
      setOpeningPortal(false);
      return;
    }
    const resp = await fetch("/api/polar/portal", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = (await resp.json().catch(() => ({}))) as {
      url?: string;
      error?: string;
    };
    if (!resp.ok || !data.url) {
      setBillingMsg(data.error ?? "Failed to open billing portal.");
      setOpeningPortal(false);
      return;
    }
    window.location.href = data.url;
  }

  async function startCheckout(plan: "studio" | "teams") {
    setCheckoutError(null);
    setCheckoutPlan(plan);
    const key = (
      plan === "studio"
        ? billingInterval === "year"
          ? "studio_annual"
          : "studio_monthly"
        : billingInterval === "year"
          ? "teams_annual"
          : "teams_monthly"
    ) as CheckoutPlan;
    setCheckoutBusy(key);
    const { data: sess } = await supabase.auth.getSession();
    const token = sess.session?.access_token;
    if (!token) {
      setCheckoutError("Session expired — please sign in again.");
      setCheckoutPlan(null);
      setCheckoutBusy(null);
      return;
    }
    const resp = await fetch("/api/polar/checkout", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ plan: key }),
    });
    const data = (await resp.json().catch(() => ({}))) as { url?: string; error?: string };
    if (!resp.ok || !data.url) {
      setCheckoutError(data.error ?? "Failed to start checkout.");
      setCheckoutPlan(null);
      setCheckoutBusy(null);
      return;
    }
    window.location.href = data.url;
  }

  async function buyTopup(key: CheckoutPlan) {
    setCheckoutError(null);
    setCheckoutBusy(key);
    const { data: sess } = await supabase.auth.getSession();
    const token = sess.session?.access_token;
    if (!token) {
      setCheckoutError("Session expired — please sign in again.");
      setCheckoutBusy(null);
      return;
    }
    const resp = await fetch("/api/polar/checkout", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ plan: key }),
    });
    const data = (await resp.json().catch(() => ({}))) as { url?: string; error?: string };
    if (!resp.ok || !data.url) {
      setCheckoutError(data.error ?? "Failed to start checkout.");
      setCheckoutBusy(null);
      return;
    }
    window.location.href = data.url;
  }

  const monthlyLimit = PLAN_LIMITS[effectivePlan].monthlyCredits;
  const linkedInMax = PLAN_LIMITS[effectivePlan].maxLinkedInAccounts;
  const subCredits = isAdmin ? Infinity : (credits?.subscription ?? 0);
  const topupCredits = credits?.topup ?? 0;
  const draftStr = isAdmin
    ? "Unlimited credits"
    : `${subCredits} remaining of ${monthlyLimit}`;
  const dailyCap = PLAN_LIMITS[effectivePlan].dailyCap;

  return (
    <Section title="Billing & plan" subtitle="Your current subscription and usage limits.">
      {billingMsg && (
        <div
          role="alert"
          className="px-3 py-2 rounded-md border border-border bg-subtle text-[13px] text-ink"
        >
          {billingMsg}
        </div>
      )}

      <div className="grid gap-4 rounded-xl border border-border bg-card p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[16px] font-semibold text-ink">
              {PLAN_LABELS[effectivePlan]} plan
            </h3>
            <span className="rounded-full border border-accent-cyan/30 bg-accent-cyan/10 px-2 py-0.5 text-[10px] font-mono uppercase tracking-[0.12em] text-accent-cyan">
              {effectiveStatus}
            </span>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-lg border border-border bg-subtle/40 px-3 py-2">
              <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                Monthly credits
              </div>
              <div className="mt-1 text-[13px] font-medium text-ink tabular-nums">{draftStr}</div>
            </div>
            {!isAdmin && topupCredits > 0 && (
              <div className="rounded-lg border border-border bg-subtle/40 px-3 py-2">
                <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                  Top-up balance
                </div>
                <div className="mt-1 text-[13px] font-medium text-ink tabular-nums">{topupCredits} credits</div>
              </div>
            )}
            <div className="rounded-lg border border-border bg-subtle/40 px-3 py-2">
              <div className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                LinkedIn accounts
              </div>
              <div className="mt-1 text-[13px] font-medium text-ink tabular-nums">{linkedInMax}</div>
            </div>
          </div>
          <div className="mt-2 text-[12px] text-muted-foreground">
            {!isAdmin && sub?.plan === "teams" && sub.seats && (
              <>
                {sub.seats} seat{sub.seats === 1 ? "" : "s"} billed
                {dailyCap > 0 && !isAdmin ? " · " : ""}
              </>
            )}
            {dailyCap > 0 && !isAdmin
              ? `${dailyCap} generation${dailyCap === 1 ? "" : "s"} per day`
              : ""}
          </div>
          {isAdmin ? (
            <div className="text-[12px] text-muted-foreground mt-0.5">
              Admin access — all features unlocked, no billing required.
            </div>
          ) : sub?.plan === "trial" && sub.trial_end ? (
            <div className="text-[12px] text-muted-foreground mt-0.5">
              Trial ends {new Date(sub.trial_end).toLocaleDateString()}
            </div>
          ) : sub && sub.plan !== "trial" && sub.current_period_end ? (
            <div className="text-[12px] text-muted-foreground mt-0.5">
              {sub.cancel_at_period_end ? "Cancels" : "Renews"} on{" "}
              {new Date(sub.current_period_end).toLocaleDateString()}
            </div>
          ) : null}
        </div>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:items-end">
          {isAdmin ? null : sub?.polar_customer_id ? (
            <button
              type="button"
              onClick={openBillingPortal}
              disabled={openingPortal}
              className="h-10 w-full rounded-md border border-accent-cyan/40 px-4 text-[13px] font-medium text-accent-cyan transition-colors hover:bg-accent-cyan/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan disabled:opacity-60 sm:w-auto"
            >
              {openingPortal ? "Opening…" : "Manage billing"}
            </button>
          ) : null}
        </div>
      </div>

      <PlanTiers
        currentPlan={effectivePlan}
        isAdmin={isAdmin}
        loadingPlan={checkoutPlan}
        billingInterval={billingInterval}
        onIntervalChange={onIntervalChange}
        error={checkoutError}
        onSelect={startCheckout}
      />

      {!isAdmin && (effectivePlan === "studio" || effectivePlan === "teams") && (
        <div className="mt-6">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h3 className="text-[14px] font-semibold text-ink">Credit top-ups</h3>
              <p className="mt-1 text-[12px] text-muted-foreground">
                Add credits when you need them. One-time purchase.
              </p>
            </div>
            <span className="text-[11px] font-mono text-muted-foreground uppercase tracking-[0.12em]">
              Never expire
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {TOPUP_PACKS.map((p) => (
              <div
                key={p.key}
                className="border border-border rounded-xl p-4 bg-card flex flex-col gap-3 transition-colors hover:border-accent-cyan/40"
              >
                <div>
                  <div className="text-[15px] font-semibold text-ink tabular-nums">
                    {p.credits} credits
                  </div>
                  <div className="text-[12px] text-muted-foreground">
                    ${p.priceUsd} — {((p.priceUsd / p.credits) * 100).toFixed(1)}¢ per credit
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => buyTopup(p.key)}
                  disabled={checkoutBusy !== null}
                  className="mt-auto h-9 rounded-md bg-ink text-surface text-[13px] font-medium hover:bg-ink/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-cyan disabled:opacity-50"
                >
                  {checkoutBusy === p.key ? "Redirecting…" : "Buy"}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </Section>
  );
}
