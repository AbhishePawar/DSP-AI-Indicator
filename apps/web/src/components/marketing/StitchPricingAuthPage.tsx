"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
  Sparkles,
  Tag,
} from "lucide-react";

import { StitchPublicFooter } from "@/components/marketing/StitchPublicFooter";
import { StitchPublicHeader } from "@/components/marketing/StitchPublicHeader";
import { enterpriseAuthApi } from "@/lib/api/enterpriseAuth";
import { useAuth } from "@/lib/auth/AuthProvider";
import { normalizePath } from "@/lib/auth/routeGuards";
import {
  computePayableBreakdown,
  fetchSyncedPricingPlans,
  getAuthoritativePricingPlans,
  validateCouponServerSide,
  type BillingCycle,
  type NormalizedPricingPlan,
} from "@/lib/commercial/pricingCatalog";
import { COMMERCIAL_PRICING_DISCLOSURE } from "@/lib/commercial/editions";

export type PricingAuthDefaultTab = "pricing" | "login" | "register";

export function StitchPricingAuthPage({
  defaultView = "pricing",
}: {
  defaultView?: PricingAuthDefaultTab;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { session, login } = useAuth();

  const initialBilling =
    searchParams?.get("billing") === "monthly" ? "monthly" : "annual";
  const initialPlanId = searchParams?.get("plan") || "professional";
  const nextParam = normalizePath(searchParams?.get("next") || "/dashboard");

  const [plans, setPlans] = useState<NormalizedPricingPlan[]>(() =>
    getAuthoritativePricingPlans(),
  );
  const [planSource, setPlanSource] = useState<"backend" | "authoritative_fallback">(
    "authoritative_fallback",
  );
  const [billing, setBilling] = useState<BillingCycle>(initialBilling);
  const [selectedPlanId, setSelectedPlanId] = useState<string>(initialPlanId);
  const [authTab, setAuthTab] = useState<"login" | "register">(
    defaultView === "register" ? "register" : "login",
  );

  // Coupon state (server-validated only)
  const [couponCode, setCouponCode] = useState(searchParams?.get("coupon") || "");
  const [couponStatus, setCouponStatus] = useState<{
    checked: boolean;
    valid: boolean;
    message: string;
  } | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);

  // Auth form state
  const [fullName, setFullName] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [authBusy, setAuthBusy] = useState(false);
  const [oauthBusy, setOauthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetchSyncedPricingPlans().then((result) => {
      if (!active) return;
      setPlans(result.plans);
      setPlanSource(result.source);
    });
    return () => {
      active = false;
    };
  }, []);

  const selectedPlan = useMemo(
    () => plans.find((p) => p.id === selectedPlanId) ?? plans[1] ?? plans[0]!,
    [plans, selectedPlanId],
  );
  const breakdown = useMemo(
    () => computePayableBreakdown(selectedPlan, billing),
    [selectedPlan, billing],
  );

  async function handleValidateCoupon(e: React.FormEvent) {
    e.preventDefault();
    setCouponBusy(true);
    const res = await validateCouponServerSide(couponCode, selectedPlan.id, billing);
    setCouponStatus({ checked: true, valid: res.valid, message: res.message });
    setCouponBusy(false);
  }

  async function handleGoogleSignIn() {
    setOauthBusy(true);
    setAuthError(null);
    try {
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      const redirectUri = `${origin}/oauth/callback`;
      const res = await enterpriseAuthApi.oauthBegin("google", redirectUri);
      if (!res.ok || !res.result?.available || !res.result.authorization_url) {
        setAuthError(
          res.result?.message ||
            "Google OAuth requires live OAuth credentials on the production FastAPI backend.",
        );
        return;
      }
      const postAuthNext =
        selectedPlan.id && defaultView === "pricing"
          ? `/pricing?plan=${encodeURIComponent(selectedPlan.id)}&billing=${encodeURIComponent(billing)}${couponCode.trim() ? `&coupon=${encodeURIComponent(couponCode.trim())}` : ""}`
          : nextParam;
      window.sessionStorage.setItem(
        "dsp.oauth.pending",
        JSON.stringify({
          provider: "google",
          state: res.result.state ?? null,
          redirect_uri: redirectUri,
          remember_me: rememberMe,
          next: postAuthNext,
        }),
      );
      window.location.assign(res.result.authorization_url);
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : "Unable to initiate Google OAuth handshake.",
      );
    } finally {
      setOauthBusy(false);
    }
  }

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthNotice(null);

    if (!identifier.trim() || !password) {
      setAuthError("Enter your email/username and password to continue.");
      return;
    }

    setAuthBusy(true);
    try {
      if (authTab === "login") {
        await login({
          username: identifier.trim(),
          password,
          rememberMe,
          useEnterprise: true,
          useRbac: true,
        });
        router.push(nextParam);
      } else {
        if (!fullName.trim()) {
          setAuthError("Please enter your full name for registration.");
          setAuthBusy(false);
          return;
        }
        if (password.length < 8) {
          setAuthError("Password must be at least 8 characters long.");
          setAuthBusy(false);
          return;
        }
        if (password !== confirmPassword) {
          setAuthError("Passwords do not match.");
          setAuthBusy(false);
          return;
        }
        const envRes = await enterpriseAuthApi.register({
          name: fullName.trim(),
          email: identifier.trim(),
          password,
          confirm_password: confirmPassword,
        });
        if (!envRes.ok) {
          throw new Error(envRes.error || envRes.message || "Registration failed.");
        }
        setAuthNotice(
          envRes.message ||
            "Account created under DSP registration policy. Sign in with your credentials to continue.",
        );
        setAuthTab("login");
      }
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : "Authentication could not be completed.",
      );
    } finally {
      setAuthBusy(false);
    }
  }

  return (
    <div
      data-testid="stitch-pricing-auth-page"
      className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--fg)]"
    >
      <StitchPublicHeader />

      <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-10 sm:px-6 lg:py-14">
        {/* Hero Header */}
        <div className="mx-auto max-w-[760px] text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--success-border)] bg-[var(--success-bg)] px-3 py-1 font-mono text-[11px] font-semibold text-[var(--success-fg)]">
            <ShieldCheck className="size-3.5" aria-hidden />
            AUTHORITATIVE DSP SUBSCRIPTIONS &amp; ACCOUNT ACCESS
          </span>
          <h1 className="mt-3 font-display text-3xl font-bold tracking-tight text-[var(--fg)] sm:text-5xl">
            {defaultView === "login"
              ? "Sign in to DSP AI Indicator"
              : defaultView === "register"
                ? "Create Your Research Account"
                : "Transparent Plans for Evidence-First Research"}
          </h1>
          <p className="mt-3 text-[15px] leading-relaxed text-[var(--muted-foreground)]">
            Single synchronized commercial catalog across public pricing, account billing,
            and administration. Switch between monthly and annual billing with full GST
            transparency.
          </p>

          {/* Billing Cycle Toggle */}
          <div className="mt-6 inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--card)] p-1">
            <button
              type="button"
              onClick={() => setBilling("monthly")}
              data-testid="billing-toggle-monthly"
              aria-pressed={billing === "monthly"}
              className={`rounded-full px-4 py-1.5 text-[13px] font-bold transition-colors ${
                billing === "monthly"
                  ? "bg-[#14243B] text-white dark:bg-[#B7C7E5] dark:text-[#031427]"
                  : "text-[var(--muted-foreground)] hover:text-[var(--fg)]"
              }`}
            >
              Monthly Billing
            </button>
            <button
              type="button"
              onClick={() => setBilling("annual")}
              data-testid="billing-toggle-annual"
              aria-pressed={billing === "annual"}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[13px] font-bold transition-colors ${
                billing === "annual"
                  ? "bg-[#14243B] text-white dark:bg-[#B7C7E5] dark:text-[#031427]"
                  : "text-[var(--muted-foreground)] hover:text-[var(--fg)]"
              }`}
            >
              Annual Billing
              <span className="rounded-full bg-[var(--dsp-gold-soft)] px-2 py-0.5 font-mono text-[10px] text-[#8A6D22] dark:text-[#EAC166]">
                Save ~17%
              </span>
            </button>
          </div>
        </div>

        {/* Two-Column Split: Plans + Account Access Card */}
        <div className="mt-10 grid gap-8 lg:grid-cols-12">
          {/* Left: Dynamic Authoritative Plans */}
          <div className="space-y-6 lg:col-span-7">
            <div className="grid gap-4 md:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
              {plans.map((plan) => {
                const b = computePayableBreakdown(plan, billing);
                const selected = plan.id === selectedPlan.id;
                return (
                  <article
                    key={plan.id}
                    data-testid={`plan-card-${plan.id}`}
                    className={`flex flex-col justify-between rounded-[12px] border p-5 transition-colors ${
                      selected
                        ? "border-[var(--accent)] bg-[var(--card)] ring-1 ring-[var(--accent)]"
                        : "border-[var(--border)] bg-[var(--card)] hover:border-[var(--accent)]/50"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="font-display text-xl font-bold text-[var(--fg)]">
                          {plan.name}
                        </h2>
                        {plan.highlighted && (
                          <span className="rounded-full bg-[var(--success-bg)] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--success-fg)]">
                            Most Popular
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[12px] text-[var(--muted-foreground)]">
                        {plan.tagline}
                      </p>

                      <div className="mt-4 border-y border-[var(--border)] py-3">
                        {b.customQuote ? (
                          <p className="font-mono text-2xl font-bold text-[var(--fg)]">
                            Custom
                          </p>
                        ) : b.baseInr === 0 ? (
                          <p className="font-mono text-2xl font-bold text-[var(--fg)]">
                            ₹0
                            <span className="ml-1 font-sans text-[12px] font-normal text-[var(--muted-foreground)]">
                              / forever
                            </span>
                          </p>
                        ) : (
                          <>
                            <p className="font-mono text-2xl font-bold tabular-nums text-[var(--fg)]">
                              ₹{b.baseInr.toLocaleString("en-IN")}
                              <span className="ml-1 font-sans text-[12px] font-normal text-[var(--muted-foreground)]">
                                / {billing === "annual" ? "year" : "month"}
                              </span>
                            </p>
                            <p className="mt-1 font-mono text-[11px] tabular-nums text-[var(--muted-foreground)]">
                              + ₹{b.gstInr.toLocaleString("en-IN")} GST (18%) ={" "}
                              <strong className="text-[var(--fg)]">
                                ₹{b.totalInr.toLocaleString("en-IN")}
                              </strong>
                            </p>
                            {billing === "annual" && b.annualSavingsInr > 0 && (
                              <p className="mt-1 font-mono text-[11px] font-semibold text-[var(--success-fg)]">
                                Genuine savings: ₹{b.annualSavingsInr.toLocaleString("en-IN")} (
                                {b.annualSavingsPct}%) vs monthly
                              </p>
                            )}
                          </>
                        )}
                      </div>

                      <ul className="mt-4 space-y-2 text-[12px] text-[var(--muted-foreground)]">
                        {plan.featureBullets.map((feat) => (
                          <li key={feat} className="flex items-start gap-2">
                            <Check
                              className="mt-0.5 size-3.5 shrink-0 text-[var(--accent)]"
                              aria-hidden
                            />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSelectedPlanId(plan.id)}
                      className={`mt-5 w-full rounded-[8px] px-3 py-2 text-[13px] font-bold transition-colors ${
                        selected
                          ? "bg-[#14243B] text-white dark:bg-[#B7C7E5] dark:text-[#031427]"
                          : "border border-[var(--border)] bg-[var(--surface-low)] text-[var(--fg)] hover:border-[var(--accent)]"
                      }`}
                    >
                      {selected
                        ? "Selected Plan"
                        : plan.id === "enterprise"
                          ? "Request Enterprise Quote"
                          : `Select ${plan.name}`}
                    </button>
                  </article>
                );
              })}
            </div>

            {/* Selected Order Summary & Server-Side Coupon Check */}
            <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-lg font-bold text-[var(--fg)]">
                    Payable Summary — {selectedPlan.name} ({billing})
                  </h3>
                  <p className="font-mono text-[11px] text-[var(--muted-foreground)]">
                    Catalog source:{" "}
                    {planSource === "backend"
                      ? "Synchronized via /api/v1/saas/plans"
                      : "Authoritative PRODUCT_EDITIONS baseline"}
                  </p>
                </div>
                <span className="font-mono text-lg font-bold tabular-nums text-[var(--accent)]">
                  {breakdown.customQuote
                    ? "Custom Contract"
                    : breakdown.totalInr === 0
                      ? "₹0 payable"
                      : `₹${breakdown.totalInr.toLocaleString("en-IN")} total`}
                </span>
              </div>

              <form onSubmit={handleValidateCoupon} className="flex flex-wrap gap-2">
                <div className="relative min-w-[200px] flex-1">
                  <Tag
                    className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-[var(--muted-foreground)]"
                    aria-hidden
                  />
                  <input
                    type="text"
                    value={couponCode}
                    onChange={(e) => setCouponCode(e.target.value)}
                    placeholder="Have a verified promo code? Validate server-side"
                    aria-label="Coupon code"
                    className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] py-2 pl-9 pr-3 text-[13px] text-[var(--fg)]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={couponBusy}
                  className="rounded-[8px] border border-[var(--border)] bg-[var(--surface-low)] px-4 py-2 text-[13px] font-bold text-[var(--fg)] hover:border-[var(--accent)] disabled:opacity-60"
                >
                  {couponBusy ? "Validating…" : "Apply Code"}
                </button>
              </form>

              {couponStatus && (
                <p
                  role="status"
                  className={`rounded-[8px] border px-3 py-2 text-[12px] ${
                    couponStatus.valid
                      ? "border-[var(--success-border)] bg-[var(--success-bg)] text-[var(--success-fg)]"
                      : "border-[var(--border)] bg-[var(--surface-low)] text-[var(--muted-foreground)]"
                  }`}
                >
                  {couponStatus.message}
                </p>
              )}

              <p className="text-[11px] leading-relaxed text-[var(--muted-foreground)]">
                {COMMERCIAL_PRICING_DISCLOSURE}
              </p>
            </section>
          </div>

          {/* Right: Authentication & Registration Card */}
          <div className="lg:col-span-5">
            <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6 shadow-sm">
              {session ? (
                <div className="space-y-4">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--success-bg)] px-3 py-1 font-mono text-[11px] font-semibold text-[var(--success-fg)]">
                    <Sparkles className="size-3.5" aria-hidden />
                    SIGNED IN SESSION ACTIVE
                  </span>
                  <h2 className="font-display text-2xl font-bold text-[var(--fg)]">
                    Welcome back to DSP AI Indicator
                  </h2>
                  <p className="text-[13px] text-[var(--muted-foreground)]">
                    Your workspace session is active. Proceed directly to your
                    research workspace or review account preferences.
                  </p>
                  <div className="flex flex-col gap-2 pt-2">
                    <Link
                      href="/dashboard"
                      className="inline-flex items-center justify-center gap-2 rounded-[8px] bg-[#14243B] px-4 py-2.5 text-[14px] font-bold text-white hover:bg-[#1e3454] dark:bg-[#B7C7E5] dark:text-[#031427]"
                    >
                      Open Research Workspace
                      <ArrowRight className="size-4" aria-hidden />
                    </Link>
                    <Link
                      href="/settings"
                      className="inline-flex items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--surface-low)] px-4 py-2.5 text-[13px] font-bold text-[var(--fg)] hover:border-[var(--accent)]"
                    >
                      Manage Account &amp; Preferences
                    </Link>
                  </div>
                </div>
              ) : (
                <>
                  <div
                    role="tablist"
                    aria-label="Account access mode"
                    className="grid grid-cols-2 gap-1 rounded-[8px] border border-[var(--border)] bg-[var(--surface-low)] p-1"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={authTab === "login"}
                      onClick={() => {
                        setAuthTab("login");
                        setAuthError(null);
                      }}
                      className={`rounded-[6px] py-2 text-[13px] font-bold transition-colors ${
                        authTab === "login"
                          ? "bg-[var(--card)] text-[var(--fg)] shadow-sm"
                          : "text-[var(--muted-foreground)] hover:text-[var(--fg)]"
                      }`}
                    >
                      Sign In
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={authTab === "register"}
                      onClick={() => {
                        setAuthTab("register");
                        setAuthError(null);
                      }}
                      className={`rounded-[6px] py-2 text-[13px] font-bold transition-colors ${
                        authTab === "register"
                          ? "bg-[var(--card)] text-[var(--fg)] shadow-sm"
                          : "text-[var(--muted-foreground)] hover:text-[var(--fg)]"
                      }`}
                    >
                      Join Free
                    </button>
                  </div>

                  {/* Google OAuth Sign-In */}
                  <div className="mt-5">
                    <button
                      type="button"
                      onClick={() => void handleGoogleSignIn()}
                      disabled={oauthBusy}
                      data-testid="google-oauth-btn"
                      className="flex w-full items-center justify-center gap-2.5 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-4 py-2.5 text-[13px] font-bold text-[var(--fg)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--surface-low)] disabled:opacity-60"
                    >
                      <span className="grid size-5 place-items-center rounded-full bg-[#14243B] font-mono text-[11px] font-bold text-white">
                        G
                      </span>
                      {oauthBusy ? "Connecting to Google…" : "Continue with Google"}
                    </button>
                  </div>

                  <div className="my-5 flex items-center gap-3">
                    <div className="h-px flex-1 bg-[var(--border)]" />
                    <span className="font-mono text-[11px] uppercase text-[var(--muted-foreground)]">
                      or email credentials
                    </span>
                    <div className="h-px flex-1 bg-[var(--border)]" />
                  </div>

                  <form onSubmit={handleAuthSubmit} className="space-y-3.5">
                    {authTab === "register" && (
                      <div>
                        <label
                          htmlFor="auth-fullname"
                          className="mb-1 block text-[12px] font-bold text-[var(--fg)]"
                        >
                          Full Name
                        </label>
                        <input
                          id="auth-fullname"
                          type="text"
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="e.g., Aarav Mehta"
                          autoComplete="name"
                          className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[13px] text-[var(--fg)]"
                        />
                      </div>
                    )}

                    <div>
                      <label
                        htmlFor="auth-identifier"
                        className="mb-1 block text-[12px] font-bold text-[var(--fg)]"
                      >
                        {authTab === "register" ? "Work or Personal Email" : "Email or Username"}
                      </label>
                      <input
                        id="auth-identifier"
                        type={authTab === "register" ? "email" : "text"}
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        placeholder="analyst@institution.com"
                        autoComplete="username"
                        className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[13px] text-[var(--fg)]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="auth-password"
                        className="mb-1 block text-[12px] font-bold text-[var(--fg)]"
                      >
                        Password
                      </label>
                      <div className="relative">
                        <input
                          id="auth-password"
                          type={showPassword ? "text" : "password"}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Minimum 8 characters"
                          autoComplete={
                            authTab === "register" ? "new-password" : "current-password"
                          }
                          className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] py-2 pl-3 pr-10 text-[13px] text-[var(--fg)]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? "Hide password" : "Show password"}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)] hover:text-[var(--fg)]"
                        >
                          {showPassword ? (
                            <EyeOff className="size-4" aria-hidden />
                          ) : (
                            <Eye className="size-4" aria-hidden />
                          )}
                        </button>
                      </div>
                    </div>

                    {authTab === "register" && (
                      <div>
                        <label
                          htmlFor="auth-confirm-password"
                          className="mb-1 block text-[12px] font-bold text-[var(--fg)]"
                        >
                          Confirm Password
                        </label>
                        <input
                          id="auth-confirm-password"
                          type={showPassword ? "text" : "password"}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter password"
                          autoComplete="new-password"
                          className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[13px] text-[var(--fg)]"
                        />
                      </div>
                    )}

                    {authTab === "login" && (
                      <div className="flex items-center justify-between text-[12px]">
                        <label className="flex items-center gap-2 text-[var(--muted-foreground)]">
                          <input
                            type="checkbox"
                            checked={rememberMe}
                            onChange={(e) => setRememberMe(e.target.checked)}
                            className="accent-[var(--accent)]"
                          />
                          Remember this device
                        </label>
                        <Link
                          href="/forgot-password"
                          className="font-bold text-[var(--accent)] hover:underline"
                        >
                          Forgot password?
                        </Link>
                      </div>
                    )}

                    {authError && (
                      <div
                        role="alert"
                        className="rounded-[8px] border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-[12px] text-[var(--danger-fg)]"
                      >
                        {authError}
                      </div>
                    )}

                    {authNotice && (
                      <div
                        role="status"
                        className="rounded-[8px] border border-[var(--success-border)] bg-[var(--success-bg)] px-3 py-2 text-[12px] text-[var(--success-fg)]"
                      >
                        {authNotice}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={authBusy}
                      data-testid="auth-submit-btn"
                      className="flex w-full items-center justify-center gap-2 rounded-[8px] bg-[#14243B] px-4 py-2.5 text-[14px] font-bold text-white transition-colors hover:bg-[#1e3454] disabled:opacity-60 dark:bg-[#B7C7E5] dark:text-[#031427]"
                    >
                      <Lock className="size-3.5" aria-hidden />
                      {authBusy
                        ? "Authenticating…"
                        : authTab === "login"
                          ? "Sign In to Research Workspace"
                          : "Create Free Research Account"}
                    </button>
                  </form>
                </>
              )}
            </section>
          </div>
        </div>
      </main>

      <StitchPublicFooter />
    </div>
  );
}
