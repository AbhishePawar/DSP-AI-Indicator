"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Bell,
  CheckCircle2,
  Info,
  Monitor,
  Moon,
  RotateCcw,
  Save,
  Shield,
  Sliders,
  Sun,
  User,
} from "lucide-react";

import { useAuth } from "@/lib/auth/AuthProvider";
import { env } from "@/lib/env";
import { useTheme, type ThemeMode } from "@/providers/ThemeProvider";

export type UserResearchPreferences = {
  defaultResearchMode: "simple" | "detailed";
  currencyDisplay: "INR" | "USD";
  density: "comfortable" | "compact";
  fontScale: "sm" | "md" | "lg";
  reducedMotion: boolean;
  emailDigest: boolean;
  filingAlerts: boolean;
  shareOwnerNameByDefault: boolean;
};

const STORAGE_KEY = "dsp.user.preferences.v1";

const DEFAULT_PREFS: UserResearchPreferences = {
  defaultResearchMode: "simple",
  currencyDisplay: "INR",
  density: "comfortable",
  fontScale: "md",
  reducedMotion: false,
  emailDigest: true,
  filingAlerts: true,
  shareOwnerNameByDefault: false,
};

function loadLocalPreferences(): UserResearchPreferences {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<UserResearchPreferences>) };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function AccountSettingsView() {
  const { user, session } = useAuth();
  const { mode, setMode } = useTheme();
  const [prefs, setPrefs] = useState<UserResearchPreferences>(DEFAULT_PREFS);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  useEffect(() => {
    const local = loadLocalPreferences();
    setPrefs(local);
    applyDomPreferences(local);
  }, []);

  function applyDomPreferences(next: UserResearchPreferences) {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    root.dataset.density = next.density;
    root.dataset.fontScale = next.fontScale;
    root.dataset.motion = next.reducedMotion ? "reduce" : "normal";
  }

  function updatePref<K extends keyof UserResearchPreferences>(
    key: K,
    value: UserResearchPreferences[K],
  ) {
    setPrefs((prev) => {
      const next = { ...prev, [key]: value };
      applyDomPreferences(next);
      return next;
    });
    setStatusMessage(null);
  }

  async function handleSave() {
    setSaving(true);
    setStatusMessage(null);
    setSyncNotice(null);

    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
      applyDomPreferences(prefs);
    } catch {
      // Ignore storage errors in private browsing.
    }

    try {
      const res = await fetch(`${env.apiBaseUrl}/auth/me/preferences`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        credentials: "include",
        body: JSON.stringify({ ...prefs, theme: mode }),
      });
      if (res.status === 501) {
        const body = (await res.json().catch(() => ({}))) as { detail?: string };
        setStatusMessage("Preferences saved to this browser.");
        setSyncNotice(
          body.detail ||
            "Cross-device cloud sync requires the live authenticated FastAPI backend; changes are active locally.",
        );
      } else if (res.ok) {
        setStatusMessage("Preferences saved and synchronized with your account.");
      } else {
        setStatusMessage("Saved locally on this device.");
        setSyncNotice(`Remote sync returned HTTP ${res.status}.`);
      }
    } catch {
      setStatusMessage("Saved locally on this device.");
      setSyncNotice("Remote preferences service unreachable.");
    } finally {
      setSaving(false);
    }
  }

  function handleReset() {
    setPrefs(DEFAULT_PREFS);
    setMode("light");
    applyDomPreferences(DEFAULT_PREFS);
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    setStatusMessage("Restored default DSP institutional research preferences.");
    setSyncNotice(null);
  }

  return (
    <div data-testid="account-settings-view" className="mx-auto max-w-[960px] space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--accent)]">
            Account &amp; Workspace Preferences
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-[var(--fg)]">
            Settings &amp; Research Preferences
          </h1>
          <p className="mt-1 text-[14px] text-[var(--muted-foreground)]">
            Configure appearance, default research mode, INR/USD display formatting,
            and privacy defaults across your DSP AI Indicator workspace.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3.5 py-2 text-[13px] font-bold text-[var(--fg)] transition-colors hover:bg-[var(--surface-low)]"
          >
            <RotateCcw className="size-3.5" aria-hidden />
            Reset
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            data-testid="save-settings-btn"
            className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#14243B] px-4 py-2 text-[13px] font-bold text-white transition-colors hover:bg-[#1e3454] disabled:opacity-60 dark:bg-[#B7C7E5] dark:text-[#031427]"
          >
            <Save className="size-3.5" aria-hidden />
            {saving ? "Saving…" : "Save Preferences"}
          </button>
        </div>
      </header>

      {statusMessage && (
        <div
          role="status"
          className="flex flex-col gap-1 rounded-[10px] border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-3 text-[13px] text-[var(--success-fg)]"
        >
          <span className="flex items-center gap-2 font-bold">
            <CheckCircle2 className="size-4 shrink-0" aria-hidden />
            {statusMessage}
          </span>
          {syncNotice && (
            <span className="flex items-center gap-1.5 text-[12px] text-[var(--muted-foreground)]">
              <Info className="size-3.5 shrink-0" aria-hidden />
              {syncNotice}
            </span>
          )}
        </div>
      )}

      {/* Profile Summary Card */}
      <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="grid size-12 place-items-center rounded-full border border-[var(--dsp-gold)]/50 bg-[#14243B] font-mono text-sm font-bold text-[#EAC166]">
              {(user?.displayName || "DS").slice(0, 2).toUpperCase()}
            </div>
            <div>
              <h2 className="flex items-center gap-2 text-[16px] font-bold text-[var(--fg)]">
                <User className="size-4 text-[var(--accent)]" aria-hidden />
                {user?.displayName || "Guest Visitor"}
              </h2>
              <p className="font-mono text-[12px] text-[var(--muted-foreground)]">
                {user?.email || "Not signed in"} · Role:{" "}
                <span className="font-semibold text-[var(--fg)]">
                  {session?.authMethod === "preview"
                    ? "Preview Analyst (Non-Admin)"
                    : user?.role || "Standard Investor"}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/pricing"
              className="rounded-[8px] border border-[var(--border)] bg-[var(--surface-low)] px-3.5 py-2 text-[13px] font-bold text-[var(--fg)] hover:border-[var(--accent)]"
            >
              Manage Plan
            </Link>
            <Link
              href="/profile"
              className="rounded-[8px] border border-[var(--border)] bg-[var(--card)] px-3.5 py-2 text-[13px] font-bold text-[var(--fg)] hover:border-[var(--accent)]"
            >
              Security &amp; Sessions
            </Link>
          </div>
        </div>
      </section>

      {/* Appearance & Theme */}
      <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6 space-y-5">
        <div className="flex items-center gap-2">
          <Sliders className="size-4 text-[var(--accent)]" aria-hidden />
          <h2 className="font-display text-xl font-bold text-[var(--fg)]">
            Appearance &amp; Typography
          </h2>
        </div>

        <div className="grid gap-5 md:grid-cols-2">
          <div>
            <p className="text-[13px] font-bold text-[var(--fg)]">Color Theme</p>
            <p className="mb-2.5 text-[12px] text-[var(--muted-foreground)]">
              Light (#F8F9FF) or Deep Navy Dark (#031427) calibrated for long reading sessions.
            </p>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: "light", label: "Light", icon: Sun },
                  { id: "dark", label: "Dark", icon: Moon },
                  { id: "system", label: "System", icon: Monitor },
                ] as { id: ThemeMode; label: string; icon: typeof Sun }[]
              ).map((option) => {
                const Icon = option.icon;
                const selected = mode === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => setMode(option.id)}
                    aria-pressed={selected}
                    className={`flex items-center justify-center gap-1.5 rounded-[8px] border px-3 py-2 text-[13px] font-bold transition-colors ${
                      selected
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-[var(--border)] bg-[var(--surface-low)] text-[var(--fg)] hover:border-[var(--accent)]/60"
                    }`}
                  >
                    <Icon className="size-3.5" aria-hidden />
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="text-[13px] font-bold text-[var(--fg)]">
              Information Density &amp; Text Scale
            </p>
            <p className="mb-2.5 text-[12px] text-[var(--muted-foreground)]">
              Adjust financial table spacing and base reading size.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="Layout density"
                value={prefs.density}
                onChange={(e) =>
                  updatePref("density", e.target.value as "comfortable" | "compact")
                }
                className="rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[13px] text-[var(--fg)]"
              >
                <option value="comfortable">Comfortable density</option>
                <option value="compact">Compact analyst density</option>
              </select>
              <select
                aria-label="Font scale"
                value={prefs.fontScale}
                onChange={(e) =>
                  updatePref("fontScale", e.target.value as "sm" | "md" | "lg")
                }
                className="rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[13px] text-[var(--fg)]"
              >
                <option value="sm">Small (14px)</option>
                <option value="md">Standard (16px)</option>
                <option value="lg">Large (18px)</option>
              </select>
            </div>
          </div>
        </div>
      </section>

      {/* Research Engine Defaults */}
      <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6 space-y-5">
        <div className="flex items-center gap-2">
          <Shield className="size-4 text-[var(--accent)]" aria-hidden />
          <h2 className="font-display text-xl font-bold text-[var(--fg)]">
            Research Engine &amp; Sharing Defaults
          </h2>
        </div>

        <div className="grid gap-5 md:grid-cols-2">
          <div>
            <label
              htmlFor="default-research-mode"
              className="block text-[13px] font-bold text-[var(--fg)]"
            >
              Default Research Mode
            </label>
            <p className="mb-2 text-[12px] text-[var(--muted-foreground)]">
              Choose which of the two official DSP research modes opens by default.
            </p>
            <select
              id="default-research-mode"
              value={prefs.defaultResearchMode}
              onChange={(e) =>
                updatePref(
                  "defaultResearchMode",
                  e.target.value as "simple" | "detailed",
                )
              }
              className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[13px] text-[var(--fg)]"
            >
              <option value="simple">Simple Search (Conversational Copilot)</option>
              <option value="detailed">
                Detailed DSP AI Analysis (17-Section Institutional Report)
              </option>
            </select>
          </div>

          <div>
            <label
              htmlFor="currency-display"
              className="block text-[13px] font-bold text-[var(--fg)]"
            >
              Reporting Currency Preference
            </label>
            <p className="mb-2 text-[12px] text-[var(--muted-foreground)]">
              Used for Indian equities (₹ Crores) and global issuers (USD).
            </p>
            <select
              id="currency-display"
              value={prefs.currencyDisplay}
              onChange={(e) =>
                updatePref("currencyDisplay", e.target.value as "INR" | "USD")
              }
              className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[13px] text-[var(--fg)]"
            >
              <option value="INR">INR (₹ Crores / Lakhs — Indian Standard)</option>
              <option value="USD">USD ($ Millions / Billions)</option>
            </select>
          </div>
        </div>

        <div className="space-y-3 border-t border-[var(--border)] pt-4">
          <div className="flex items-center gap-2">
            <Bell className="size-4 text-[var(--accent)]" aria-hidden />
            <h3 className="text-[14px] font-bold text-[var(--fg)]">
              Alerts &amp; Privacy Controls
            </h3>
          </div>

          {(
            [
              {
                key: "filingAlerts",
                label: "Quarterly filing & forensic alert digest",
                desc: "Notify when covered watchlist issuers publish new SEBI/exchange filings.",
              },
              {
                key: "emailDigest",
                label: "Weekly DSP Research Blog briefs",
                desc: "Receive verified editorial research notes published by DSP analysts.",
              },
              {
                key: "shareOwnerNameByDefault",
                label: "Display my name on public shared report links by default",
                desc: "Off by default. You can always override this per report when consenting to share.",
              },
              {
                key: "reducedMotion",
                label: "Reduce interface motion",
                desc: "Disables page enter and progress animations across the workspace.",
              },
            ] as const
          ).map((toggle) => (
            <label
              key={toggle.key}
              className="flex cursor-pointer items-start justify-between gap-4 rounded-[8px] border border-[var(--border)] bg-[var(--surface-low)] p-3.5"
            >
              <div>
                <p className="text-[13px] font-bold text-[var(--fg)]">{toggle.label}</p>
                <p className="text-[12px] text-[var(--muted-foreground)]">{toggle.desc}</p>
              </div>
              <input
                type="checkbox"
                checked={prefs[toggle.key]}
                onChange={(e) => updatePref(toggle.key, e.target.checked)}
                className="mt-1 size-4 accent-[var(--accent)]"
              />
            </label>
          ))}
        </div>
      </section>
    </div>
  );
}
