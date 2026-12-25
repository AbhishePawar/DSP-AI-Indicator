"use client";

import {
  AlertCircle,
  Check,
  CheckCircle2,
  Globe,
  Lock,
  Mail,
  ShieldCheck,
  Tag,
  UserPlus,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent } from "react";

import { StitchPublicFooter } from "@/components/stitch/StitchPublicFooter";
import { StitchPublicHeader } from "@/components/stitch/StitchPublicHeader";
import { enterpriseAuthApi } from "@/lib/api/enterpriseAuth";
import { useAuth } from "@/lib/auth/AuthProvider";
import {
  COMMERCIAL_PRICING_DISCLOSURE,
  FEATURE_MATRIX_ROWS,
} from "@/lib/commercial/editions";
import {
  formatCurrency,
  getAuthoritativePricingPlans,
  type BillingCycle,
  type PricingCurrency,
} from "@/lib/commercial/pricingCatalog";
import { env } from "@/lib/env";

type AuthMode = "login" | "register";

export function StitchPricingAuthPage({
  initialSection = "pricing",
}: {
  initialSection?: "pricing" | "login" | "register";
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login, session } = useAuth();

  const [cycle, setCycle] = useState<BillingCycle>("annual");
  const [currency, setCurrency] = useState<PricingCurrency>("INR");
  const [authMode, setAuthMode] = useState<AuthMode>(
    initialSection === "register" ? "register" : "login",
  );
  const [selectedPlanId, setSelectedPlanId] = useState<string>("professional");

  // Promo code state (strictly backend validated — zero hardcoded discounts)
  const [promoCode, setPromoCode] = useState("");
  const [promoMessage, setPromoMessage] = useState<string | null>(null);
  const [promoChecking, setPromoChecking] = useState(false);

  // Auth form state
  const [fullName, setFullName] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSuccess, setAuthSuccess] = useState<string | null>(null);

  const nextPath = searchParams?.get("next") || "/dashboard";

  const plans = useMemo(
    () => getAuthoritativePricingPlans(cycle, currency),
    [cycle, currency],
  );

  useEffect(() => {
    if (initialSection === "register") setAuthMode("register");
    if (initialSection === "login") setAuthMode("login");
  }, [initialSection]);

  async function handleValidatePromo(event: FormEvent) {
    event.preventDefault();
    const cleaned = promoCode.trim();
    if (!cleaned) return;
    setPromoChecking(true);
    setPromoMessage(null);
    try {
      const res = await fetch(`${env.apiBaseUrl}/saas/coupons/validate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: cleaned, plan_id: selectedPlanId, cycle }),
      });
      const data = (await res.json().catch(() => null)) as {
        detail?: string;
        message?: string;
        valid?: boolean;
      } | null;
      if (res.ok && data?.valid) {
        setPromoMessage(data.message || "Promo code applied by billing server.");
      } else {
        setPromoMessage(
          data?.detail ||
            data?.message ||
            "Promo code validation is unavailable until live billing is enabled.",
        );
      }
    } catch {
      setPromoMessage("Unable to reach billing server to validate promo code.");
    } finally {
      setPromoChecking(false);
    }
  }

  async function handleGoogleOAuth() {
    setOauthLoading(true);
    setAuthError(null);
    try {
      const redirectUri = `${window.location.origin}/oauth/callback`;
      const res = await enterpriseAuthApi.oauthBegin("google", redirectUri);
      const authUrl = res.result?.authorization_url;
      if (res.result?.available && authUrl) {
        window.location.assign(authUrl);
        return;
      }
      setAuthError(
        res.result?.message ||
          "Google OAuth sign-in is not configured on this environment. Use email and password sign-in or connect the production FastAPI auth backend.",
      );
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : "Unable to initiate Google OAuth sign-in.",
      );
    } finally {
      setOauthLoading(false);
    }
  }

  async function handleAuthSubmit(event: FormEvent) {
    event.preventDefault();
    setAuthError(null);
    setAuthSuccess(null);

    if (!identifier.trim() || !password) {
      setAuthError("Please enter your email/username and password.");
      return;
    }

    setSubmitting(true);
    try {
      if (authMode === "register") {
        if (!fullName.trim()) {
          setAuthError("Please enter your full name to create an account.");
          return;
        }
        if (password.length < 8) {
          setAuthError("Password must be at least 8 characters.");
          return;
        }
        if (password !== confirmPassword) {
          setAuthError("Passwords do not match.");
          return;
        }
        const res = await enterpriseAuthApi.register({
          name: fullName.trim(),
          email: identifier.trim(),
          password,
          confirm_password: confirmPassword,
        });
        setAuthSuccess(
          res.message ||
            "Registration request processed. Please verify your email or sign in below.",
        );
        setAuthMode("login");
        return;
      }

      await login({ username: identifier.trim(), password });
      router.replace(nextPath.startsWith("/") ? nextPath : "/dashboard");
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : "Authentication failed. Please verify your credentials.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  const showPricingFirst = initialSection === "pricing";

  return (
    <div data-testid="stitch-pricing-auth-page" className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--fg)]">
      <StitchPublicHeader />

      <main className="mx-auto w-full max-w-[1160px] flex-1 space-y-12 px-4 py-10 sm:px-6">
        {/* Hero */}
        <section className="mx-auto max-w-3xl text-center">
          <p className="section-label">Transparent Subscriptions &amp; Secure Account Access</p>
          <h1 className="font-display text-[36px] font-semibold leading-tight text-[var(--fg)] sm:text-[42px]">
            {showPricingFirst
              ? "Institutional Research Depth. Transparent Pricing."
              : authMode === "register"
                ? "Create Your DSP AI Indicator Account"
                : "Sign In to DSP AI Indicator"}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-[var(--muted)] sm:text-base">
            Single authoritative subscription plans synchronized across public pricing,
            account settings, and enterprise governance — with zero hidden fees.
          </p>
        </section>

        {/* Auth Card Section (prioritized first on /login and /register) */}
        <section
          id="account-access"
          className={`mx-auto max-w-[520px] rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[var(--shadow-md)] sm:p-8 ${
            showPricingFirst ? "order-2" : "order-1"
          }`}
        >
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-4">
            <div role="tablist" aria-label="Account access mode" className="inline-flex rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] p-0.5">
              <button
                type="button"
                role="tab"
                data-testid="auth-tab-login"
                aria-selected={authMode === "login"}
                onClick={() => {
                  setAuthMode("login");
                  setAuthError(null);
                }}
                className={`rounded-[8px] px-4 py-1.5 text-xs font-semibold transition-colors duration-[120ms] ease-out ${
                  authMode === "login"
                    ? "bg-[var(--primary)] text-[var(--on-primary)] hover:opacity-90"
                    : "text-[var(--muted)] hover:text-[var(--fg)]"
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                role="tab"
                data-testid="auth-tab-register"
                aria-selected={authMode === "register"}
                onClick={() => {
                  setAuthMode("register");
                  setAuthError(null);
                }}
                className={`rounded-[8px] px-4 py-1.5 text-xs font-semibold transition-colors duration-[120ms] ease-out ${
                  authMode === "register"
                    ? "bg-[var(--primary)] text-[var(--on-primary)] hover:opacity-90"
                    : "text-[var(--muted)] hover:text-[var(--fg)]"
                }`}
              >
                Join Free
              </button>
            </div>
            {session ? (
              <Link
                href="/dashboard"
                className="font-mono text-[11px] font-semibold text-[var(--accent)] hover:underline"
              >
                Open Workspace →
              </Link>
            ) : null}
          </div>

          <div className="mt-5 space-y-4">
            <button
              type="button"
              data-testid="google-oauth-button"
              disabled={oauthLoading}
              onClick={() => void handleGoogleOAuth()}
              className="flex min-h-11 w-full items-center justify-center gap-2.5 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-4 text-sm font-semibold text-[var(--fg)] transition-colors duration-[120ms] ease-out hover:border-[var(--accent)] disabled:opacity-60"
            >
              <Globe className="size-4 text-[var(--accent)]" aria-hidden />
              <span>{oauthLoading ? "Connecting to Google…" : "Continue with Google"}</span>
            </button>

            <div className="flex items-center gap-3 text-[11px] text-[var(--muted)]">
              <span className="h-px flex-1 bg-[var(--border)]" />
              <span className="font-mono uppercase tracking-[0.06em]">or with credentials</span>
              <span className="h-px flex-1 bg-[var(--border)]" />
            </div>

            {authError ? (
              <div
                role="alert"
                data-testid="auth-error"
                className="flex items-start gap-2 rounded-[8px] border border-[var(--danger-border)] bg-[var(--danger-bg)] p-3 text-xs text-[var(--danger-fg)]"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>{authError}</span>
              </div>
            ) : null}

            {authSuccess ? (
              <div
                role="status"
                data-testid="auth-success"
                className="flex items-start gap-2 rounded-[8px] border border-[var(--success-border)] bg-[var(--success-bg)] p-3 text-xs text-[var(--success-fg)]"
              >
                <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>{authSuccess}</span>
              </div>
            ) : null}

            <form onSubmit={(e) => void handleAuthSubmit(e)} className="space-y-3.5">
              {authMode === "register" ? (
                <label className="block space-y-1 text-xs">
                  <span className="font-semibold text-[var(--fg)]">Full Name</span>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Priya Sharma"
                    className="min-h-10 w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 text-sm text-[var(--fg)] outline-none focus:border-[var(--accent)]"
                  />
                </label>
              ) : null}

              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-[var(--fg)]">
                  {authMode === "register" ? "Work or Personal Email" : "Email or Username"}
                </span>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--muted)]" aria-hidden />
                  <input
                    type={authMode === "register" ? "email" : "text"}
                    required
                    data-testid="auth-identifier-input"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="analyst@institution.com"
                    className="min-h-10 w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] pl-9 pr-3 text-sm text-[var(--fg)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </label>

              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-[var(--fg)]">Password</span>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--muted)]" aria-hidden />
                  <input
                    type="password"
                    required
                    data-testid="auth-password-input"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="min-h-10 w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] pl-9 pr-3 text-sm text-[var(--fg)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </label>

              {authMode === "register" ? (
                <label className="block space-y-1 text-xs">
                  <span className="font-semibold text-[var(--fg)]">Confirm Password</span>
                  <input
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="min-h-10 w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 text-sm text-[var(--fg)] outline-none focus:border-[var(--accent)]"
                  />
                </label>
              ) : null}

              <button
                type="submit"
                data-testid="auth-submit-button"
                disabled={submitting}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-[8px] bg-[var(--primary)] px-4 text-sm font-semibold text-[var(--on-primary)] transition-opacity duration-[120ms] ease-out hover:opacity-90 disabled:opacity-60"
              >
                {authMode === "register" ? (
                  <UserPlus className="size-4" aria-hidden />
                ) : (
                  <ShieldCheck className="size-4" aria-hidden />
                )}
                <span>
                  {submitting
                    ? "Processing…"
                    : authMode === "register"
                      ? "Create Free Research Account"
                      : "Sign In to Research Workspace"}
                </span>
              </button>
            </form>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-[var(--muted)]">
              <Link href="/forgot-password" className="hover:text-[var(--accent)] hover:underline">
                Forgot password?
              </Link>
              <Link href="/mobile-login" className="hover:text-[var(--accent)] hover:underline">
                Mobile OTP Sign-In
              </Link>
            </div>
          </div>
        </section>

        {/* Authoritative Pricing Plans */}
        <section id="plans" className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-5 py-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[var(--fg)]">Billing Cycle:</span>
              <div className="inline-flex rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] p-0.5">
                <button
                  type="button"
                  data-testid="billing-monthly"
                  onClick={() => setCycle("monthly")}
                  className={`rounded-[8px] px-3 py-1.5 text-xs font-semibold transition-colors duration-[120ms] ease-out ${
                    cycle === "monthly"
                      ? "bg-[var(--primary)] text-[var(--on-primary)] hover:opacity-90"
                      : "text-[var(--muted)] hover:text-[var(--fg)]"
                  }`}
                >
                  Monthly
                </button>
                <button
                  type="button"
                  data-testid="billing-annual"
                  onClick={() => setCycle("annual")}
                  className={`inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-xs font-semibold transition-colors duration-[120ms] ease-out ${
                    cycle === "annual"
                      ? "bg-[var(--secondary-brand)] text-[var(--on-secondary)] hover:opacity-90"
                      : "text-[var(--muted)] hover:text-[var(--fg)]"
                  }`}
                >
                  <span>Annual</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                      cycle === "annual"
                        ? "bg-[var(--on-secondary)]/15 text-[var(--on-secondary)]"
                        : "bg-[var(--dsp-gold-soft)] text-[var(--dsp-gold-text)]"
                    }`}
                  >
                    Save ~17%
                  </span>
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-[var(--fg)]">Currency:</span>
              <div className="inline-flex rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] p-0.5">
                {(["INR", "USD"] as const).map((curr) => (
                  <button
                    key={curr}
                    type="button"
                    data-testid={`currency-${curr}`}
                    onClick={() => setCurrency(curr)}
                    className={`rounded-[8px] px-3 py-1.5 font-mono text-xs font-semibold transition-colors duration-[120ms] ease-out ${
                      currency === curr
                        ? "bg-[var(--primary)] text-[var(--on-primary)] hover:opacity-90"
                        : "text-[var(--muted)] hover:text-[var(--fg)]"
                    }`}
                  >
                    {curr}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid gap-5 lg:grid-cols-3">
            {plans.map((plan) => {
              const isHighlighted = plan.edition.id === "professional";
              return (
                <article
                  key={plan.edition.id}
                  data-testid={`pricing-plan-${plan.edition.id}`}
                  className={`flex flex-col justify-between rounded-[12px] border p-6 transition-shadow ${
                    isHighlighted
                      ? "border-[var(--accent)] bg-[var(--surface)] shadow-[var(--shadow-md)]"
                      : "border-[var(--border)] bg-[var(--surface)]"
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="font-display text-[24px] font-semibold text-[var(--fg)]">
                        {plan.edition.name}
                      </h2>
                      {isHighlighted ? (
                        <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[var(--accent)]">
                          Most Popular
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-xs text-[var(--muted)]">{plan.edition.audience}</p>

                    <div className="mt-5 border-y border-[var(--border)] py-4">
                      {plan.isCustom ? (
                        <p className="font-display text-[32px] font-bold text-[var(--fg)]">Custom</p>
                      ) : (
                        <div className="flex items-baseline gap-1.5">
                          <span className="font-mono text-[32px] font-bold tabular-nums text-[var(--fg)]">
                            {formatCurrency(plan.baseAmount ?? 0, currency)}
                          </span>
                          <span className="text-xs text-[var(--muted)]">
                            /{cycle === "annual" ? "year" : "month"}
                          </span>
                        </div>
                      )}

                      <p className="mt-1.5 text-xs text-[var(--muted)]">{plan.billingLabel}</p>

                      {!plan.isCustom && !plan.isFree && plan.totalPayable !== null ? (
                        <div className="mt-2.5 space-y-1 rounded-[8px] bg-[var(--surface-2)] p-2.5 text-[11px]">
                          <div className="flex justify-between">
                            <span className="text-[var(--muted)]">{plan.taxLabel}</span>
                          </div>
                          <div className="flex justify-between font-mono font-semibold text-[var(--fg)]">
                            <span>Total Payable</span>
                            <span className="tabular-nums">
                              {formatCurrency(plan.totalPayable, currency)}
                            </span>
                          </div>
                          {cycle === "annual" && plan.annualSavingsAmount ? (
                            <p className="font-mono text-[10px] text-[var(--success-fg)]">
                              Genuine annual savings: {formatCurrency(plan.annualSavingsAmount, currency)} (
                              {plan.annualSavingsPercent}%)
                            </p>
                          ) : null}
                        </div>
                      ) : null}
                    </div>

                    <ul className="mt-4 space-y-2 text-xs text-[var(--fg)]">
                      <li className="flex items-center gap-2">
                        <Check className="size-3.5 shrink-0 text-[var(--accent)]" aria-hidden />
                        <span>
                          <strong>{String(plan.edition.analysesPerMonth)}</strong> research analyses / month
                        </span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="size-3.5 shrink-0 text-[var(--accent)]" aria-hidden />
                        <span>
                          <strong>{String(plan.edition.exportsPerMonth)}</strong> PDF &amp; data exports / month
                        </span>
                      </li>
                      <li className="flex items-center gap-2">
                        <Check className="size-3.5 shrink-0 text-[var(--accent)]" aria-hidden />
                        <span>
                          <strong>{String(plan.edition.seatsIncluded)}</strong> seat(s) included
                        </span>
                      </li>
                      {plan.edition.trialDays > 0 ? (
                        <li className="flex items-center gap-2">
                          <Check className="size-3.5 shrink-0 text-[var(--accent)]" aria-hidden />
                          <span>{plan.edition.trialDays}-day evaluation period</span>
                        </li>
                      ) : null}
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPlanId(plan.edition.id);
                      setAuthMode("register");
                      document.getElementById("account-access")?.scrollIntoView({ behavior: "smooth" });
                    }}
                    className={`mt-6 inline-flex min-h-10 w-full items-center justify-center rounded-[8px] px-4 text-xs font-semibold transition-colors duration-[120ms] ease-out ${
                      isHighlighted
                        ? "bg-[var(--secondary-brand)] text-[var(--on-secondary)] hover:opacity-90"
                        : "border border-[var(--border)] bg-[var(--surface-2)] text-[var(--fg)] hover:border-[var(--accent)]"
                    }`}
                  >
                    {plan.isCustom
                      ? "Request Enterprise Access"
                      : plan.isFree
                        ? "Start Free Research Account"
                        : `Select ${plan.edition.name}`}
                  </button>
                </article>
              );
            })}
          </div>

          {/* Promo Code Verification (strictly server-side) */}
          <form
            onSubmit={(e) => void handleValidatePromo(e)}
            className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-5 py-4"
          >
            <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
              <Tag className="size-4 text-[var(--dsp-gold-text)]" aria-hidden />
              <span>Have an institutional or research promo code? Validate via billing API:</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={promoCode}
                onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                placeholder="Enter promo code"
                aria-label="Promo code"
                className="min-h-9 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-xs text-[var(--fg)] placeholder:text-[var(--muted)] outline-none focus:border-[var(--accent)]"
              />
              <button
                type="submit"
                disabled={promoChecking || !promoCode.trim()}
                className="inline-flex min-h-9 items-center rounded-[8px] bg-[var(--primary)] px-3.5 text-xs font-semibold text-[var(--on-primary)] hover:opacity-90 disabled:opacity-50"
              >
                {promoChecking ? "Checking…" : "Validate"}
              </button>
            </div>
            {promoMessage ? (
              <p data-testid="promo-validation-message" className="w-full text-xs text-[var(--warning-fg)]">
                {promoMessage}
              </p>
            ) : null}
          </form>

          {/* Feature Matrix */}
          <div className="overflow-x-auto rounded-[12px] border border-[var(--border)] bg-[var(--surface)]">
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface-2)] font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--muted)]">
                  <th className="px-4 py-3">Capability</th>
                  {plans.map((p) => (
                    <th key={p.edition.id} className="px-4 py-3 text-center">
                      {p.edition.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {FEATURE_MATRIX_ROWS.map((row) => (
                  <tr key={row.key}>
                    <td className="px-4 py-2.5 font-medium text-[var(--fg)]">{row.label}</td>
                    {plans.map((p) => {
                      const val = p.edition.features[row.key];
                      return (
                        <td key={p.edition.id} className="px-4 py-2.5 text-center font-mono">
                          {typeof val === "boolean" ? (val ? "✓" : "—") : String(val ?? "—")}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3 text-[11px] leading-relaxed text-[var(--muted)]">
            {COMMERCIAL_PRICING_DISCLOSURE}
          </p>
        </section>
      </main>

      <StitchPublicFooter />
    </div>
  );
}
