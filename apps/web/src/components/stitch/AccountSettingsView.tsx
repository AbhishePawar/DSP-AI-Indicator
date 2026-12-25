"use client";

import {
  CheckCircle2,
  CreditCard,
  Info,
  Moon,
  Palette,
  Shield,
  Sliders,
  Sun,
  User,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { useAuth } from "@/lib/auth/AuthProvider";
import { PRODUCT_EDITIONS } from "@/lib/commercial/editions";
import { env } from "@/lib/env";
import { useTheme } from "@/providers/ThemeProvider";

const PREFS_STORAGE_KEY = "dsp_account_research_preferences_v1";

type ResearchPrefs = {
  defaultResearchMode: "simple" | "detailed";
  defaultHorizon: "short" | "medium" | "long";
  defaultCurrency: "INR" | "USD";
  defaultBenchmark: "NIFTY50" | "SENSEX" | "SP500";
  density: "comfortable" | "compact";
  includeOwnerNameOnSharedReports: boolean;
};

const DEFAULT_PREFS: ResearchPrefs = {
  defaultResearchMode: "detailed",
  defaultHorizon: "long",
  defaultCurrency: "INR",
  defaultBenchmark: "NIFTY50",
  density: "comfortable",
  includeOwnerNameOnSharedReports: false,
};

export function AccountSettingsView() {
  const { user, session } = useAuth();
  const { mode, resolved, setMode } = useTheme();
  const [prefs, setPrefs] = useState<ResearchPrefs>(DEFAULT_PREFS);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ResearchPrefs>;
        setPrefs({ ...DEFAULT_PREFS, ...parsed });
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-density", prefs.density);
  }, [prefs.density]);

  async function handleSavePreferences() {
    setSaving(true);
    setSaveNotice(null);
    try {
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
      const res = await fetch(`${env.apiBaseUrl}/auth/me/preferences`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(prefs),
      });
      if (res.ok) {
        setSaveNotice("Preferences synchronized to your account and saved locally.");
      } else {
        setSaveNotice(
          "Preferences saved locally on this device. Server-side profile sync requires the live FastAPI backend.",
        );
      }
    } catch {
      setSaveNotice(
        "Preferences saved locally on this device. Server-side profile sync is currently unreachable.",
      );
    } finally {
      setSaving(false);
    }
  }

  const currentEdition = PRODUCT_EDITIONS[0]!;

  return (
    <div data-testid="account-settings-view" className="mx-auto w-full max-w-[960px] space-y-6 px-4 py-6 sm:px-6">
      <header className="border-b border-[var(--border)] pb-5">
        <p className="section-label">Account &amp; Workspace Preferences</p>
        <h1 className="font-display text-[30px] font-semibold leading-tight text-[var(--fg)]">
          Account Settings &amp; Research Preferences
        </h1>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Manage your research defaults, theme appearance, sharing privacy, and active DSP subscription tier.
        </p>
      </header>

      {saveNotice ? (
        <div
          role="status"
          data-testid="settings-save-notice"
          className="flex items-start gap-2.5 rounded-[8px] border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-3 text-xs text-[var(--success-fg)]"
        >
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{saveNotice}</span>
        </div>
      ) : null}

      <div className="grid gap-6 md:grid-cols-2">
        {/* Profile Card */}
        <section className="dsp-card space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--fg)]">
            <User className="size-4 text-[var(--accent)]" aria-hidden />
            <h2>Identity &amp; Session</h2>
          </div>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between border-b border-[var(--border)] py-2">
              <span className="text-[var(--muted)]">Display Name</span>
              <span className="font-semibold text-[var(--fg)]">{user?.displayName || "Guest"}</span>
            </div>
            <div className="flex justify-between border-b border-[var(--border)] py-2">
              <span className="text-[var(--muted)]">Email</span>
              <span className="font-mono text-[var(--fg)]">{user?.email || "Not linked"}</span>
            </div>
            <div className="flex justify-between border-b border-[var(--border)] py-2">
              <span className="text-[var(--muted)]">Auth Method</span>
              <span className="font-mono uppercase text-[var(--fg)]">{session?.authMethod || "none"}</span>
            </div>
            <div className="flex justify-between py-2">
              <span className="text-[var(--muted)]">Assigned Roles</span>
              <span className="font-mono text-[var(--fg)]">
                {(session?.roles ?? user?.roles ?? ["visitor"]).join(", ")}
              </span>
            </div>
          </div>
        </section>

        {/* Subscription Card */}
        <section className="dsp-card space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-bold text-[var(--fg)]">
              <CreditCard className="size-4 text-[var(--dsp-gold-text)]" aria-hidden />
              <h2>Active Subscription Plan</h2>
            </div>
            <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[var(--accent)]">
              {currentEdition.name}
            </span>
          </div>
          <p className="text-xs leading-relaxed text-[var(--muted)]">
            {currentEdition.tagline} · {String(currentEdition.analysesPerMonth)} analyses/month ·{" "}
            {String(currentEdition.exportsPerMonth)} exports/month.
          </p>
          <div className="flex items-center justify-between rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] px-3.5 py-2.5 text-xs">
            <span className="text-[var(--muted)]">Current Rate</span>
            <span className="font-mono font-bold text-[var(--fg)]">
              ₹{currentEdition.monthlyPriceInr?.toLocaleString("en-IN") ?? "0"} / month
            </span>
          </div>
          <Link
            href="/pricing"
            className="inline-flex min-h-9 items-center justify-center rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-4 text-xs font-semibold text-[var(--fg)] transition-colors duration-[120ms] ease-out hover:border-[var(--accent)]"
          >
            Compare Approved Plans &amp; Annual Savings
          </Link>
        </section>

        {/* Research Defaults */}
        <section className="dsp-card space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--fg)]">
            <Sliders className="size-4 text-[var(--accent)]" aria-hidden />
            <h2>Research Engine Defaults</h2>
          </div>

          <div className="space-y-3 text-xs">
            <label className="block space-y-1">
              <span className="font-semibold text-[var(--fg)]">Default Research Mode</span>
              <select
                aria-label="Default Research Mode"
                value={prefs.defaultResearchMode}
                onChange={(e) =>
                  setPrefs((p) => ({
                    ...p,
                    defaultResearchMode: e.target.value as "simple" | "detailed",
                  }))
                }
                className="min-h-10 w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 text-[var(--fg)]"
              >
                <option value="simple">Simple Search (Fast Thesis &amp; Snapshot)</option>
                <option value="detailed">Detailed DSP AI Analysis (17-Section Institutional Report)</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-[var(--fg)]">Default Investment Horizon</span>
              <select
                aria-label="Default Investment Horizon"
                value={prefs.defaultHorizon}
                onChange={(e) =>
                  setPrefs((p) => ({
                    ...p,
                    defaultHorizon: e.target.value as "short" | "medium" | "long",
                  }))
                }
                className="min-h-10 w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 text-[var(--fg)]"
              >
                <option value="short">Short-term (1–3 Months)</option>
                <option value="medium">Medium-term (3–12 Months)</option>
                <option value="long">Long-term Compounder (3–5+ Years)</option>
              </select>
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="font-semibold text-[var(--fg)]">Reporting Currency</span>
                <select
                  aria-label="Reporting Currency"
                  value={prefs.defaultCurrency}
                  onChange={(e) =>
                    setPrefs((p) => ({
                      ...p,
                      defaultCurrency: e.target.value as "INR" | "USD",
                    }))
                  }
                  className="min-h-10 w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 text-[var(--fg)]"
                >
                  <option value="INR">INR (₹)</option>
                  <option value="USD">USD ($)</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="font-semibold text-[var(--fg)]">Default Benchmark</span>
                <select
                  aria-label="Default Benchmark"
                  value={prefs.defaultBenchmark}
                  onChange={(e) =>
                    setPrefs((p) => ({
                      ...p,
                      defaultBenchmark: e.target.value as "NIFTY50" | "SENSEX" | "SP500",
                    }))
                  }
                  className="min-h-10 w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 text-[var(--fg)]"
                >
                  <option value="NIFTY50">NIFTY 50</option>
                  <option value="SENSEX">BSE SENSEX</option>
                  <option value="SP500">S&amp;P 500</option>
                </select>
              </label>
            </div>
          </div>
        </section>

        {/* Appearance & Privacy */}
        <section className="dsp-card space-y-4">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--fg)]">
            <Palette className="size-4 text-[var(--accent)]" aria-hidden />
            <h2>Appearance &amp; Public Sharing Privacy</h2>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <span className="block font-semibold text-[var(--fg)]">Color Theme</span>
              <div className="mt-1.5 grid grid-cols-3 gap-2">
                {(
                  [
                    { id: "light", label: "Light", icon: Sun },
                    { id: "dark", label: "Dark", icon: Moon },
                    { id: "system", label: "System", icon: Shield },
                  ] as const
                ).map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    data-testid={`settings-theme-${id}`}
                    onClick={() => setMode(id)}
                    className={`inline-flex min-h-9 items-center justify-center gap-1.5 rounded-[8px] border px-3 font-semibold transition-colors duration-[120ms] ease-out ${
                      mode === id
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--fg)]"
                    }`}
                  >
                    <Icon className="size-3.5" aria-hidden />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
              <p className="mt-1 font-mono text-[10px] text-[var(--muted)]">
                Resolved theme: {resolved}
              </p>
            </div>

            <label className="block space-y-1">
              <span className="font-semibold text-[var(--fg)]">Table &amp; Card Density</span>
              <select
                aria-label="Table Density"
                value={prefs.density}
                onChange={(e) =>
                  setPrefs((p) => ({
                    ...p,
                    density: e.target.value as "comfortable" | "compact",
                  }))
                }
                className="min-h-10 w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 text-[var(--fg)]"
              >
                <option value="comfortable">Comfortable (Default)</option>
                <option value="compact">Compact Financial Density</option>
              </select>
            </label>

            <label className="flex items-start gap-2.5 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] p-3">
              <input
                type="checkbox"
                checked={prefs.includeOwnerNameOnSharedReports}
                onChange={(e) =>
                  setPrefs((p) => ({
                    ...p,
                    includeOwnerNameOnSharedReports: e.target.checked,
                  }))
                }
                className="mt-0.5 size-4 rounded accent-[var(--accent)]"
              />
              <span className="leading-relaxed text-[var(--fg)]">
                Display my name on publicly shared research snapshots (off by default —
                explicit opt-in per DSP privacy policy).
              </span>
            </label>
          </div>
        </section>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] px-5 py-4">
        <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
          <Info className="size-4 shrink-0 text-[var(--accent)]" aria-hidden />
          <span>Research defaults apply immediately to Copilot, Detailed Analysis, and Report Sharing.</span>
        </div>
        <button
          type="button"
          data-testid="settings-save-button"
          disabled={saving}
          onClick={() => void handleSavePreferences()}
          className="inline-flex min-h-10 items-center rounded-[8px] bg-[var(--primary)] px-5 text-xs font-semibold text-[var(--on-primary)] transition-opacity duration-[120ms] ease-out hover:opacity-90 disabled:opacity-60"
        >
          {saving ? "Saving…" : "Save Preferences"}
        </button>
      </div>
    </div>
  );
}
