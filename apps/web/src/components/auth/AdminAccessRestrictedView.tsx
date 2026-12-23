"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Lock,
  ShieldAlert,
  UserCheck,
} from "lucide-react";

import { DspBrandLogo } from "@/components/brand/DspBrandLogo";
import { useAuth } from "@/lib/auth/AuthProvider";
import { env } from "@/lib/env";

export function AdminAccessRestrictedView({
  attemptedPath,
}: {
  attemptedPath?: string;
}) {
  const { user, session } = useAuth();
  const [reason, setReason] = useState("");
  const [requestState, setRequestState] = useState<
    "idle" | "submitting" | "submitted" | "unavailable" | "error"
  >("idle");
  const [serverNote, setServerNote] = useState<string | null>(null);

  const currentRoleLabel =
    session?.authMethod === "preview"
      ? "Preview Analyst (Non-Admin)"
      : user?.role || "Standard Investor";

  async function handleRequestAccess(e: React.FormEvent) {
    e.preventDefault();
    if (!reason.trim()) return;
    setRequestState("submitting");
    setServerNote(null);
    try {
      const res = await fetch(`${env.apiBaseUrl}/auth/enterprise/access-requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        credentials: "include",
        body: JSON.stringify({
          requested_role: "administrator",
          attempted_path: attemptedPath || "/admin",
          justification: reason.trim(),
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        detail?: string;
        message?: string;
      };
      if (res.status === 501) {
        setRequestState("unavailable");
        setServerNote(
          payload.detail ||
            "Access elevation requests require the live authenticated FastAPI governance backend.",
        );
        return;
      }
      if (!res.ok) {
        setRequestState("error");
        setServerNote(
          payload.detail || payload.message || `Request rejected (${res.status}).`,
        );
        return;
      }
      setRequestState("submitted");
      setServerNote(
        payload.message || "Your administrative access request has been logged for review.",
      );
      setReason("");
    } catch {
      setRequestState("error");
      setServerNote("Unable to reach the governance endpoint. Try again later.");
    }
  }

  return (
    <div
      data-testid="admin-restricted-view"
      className="flex min-h-screen flex-col items-center justify-center bg-[var(--bg)] px-4 py-12 text-[var(--fg)]"
    >
      <div className="w-full max-w-[640px] space-y-6">
        <div className="flex items-center justify-between">
          <Link href="/" className="inline-flex items-center gap-2">
            <DspBrandLogo size="sm" showWordmark />
          </Link>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-1 font-mono text-[11px] font-semibold text-[var(--danger-fg)]">
            <Lock className="size-3" aria-hidden />
            HTTP 403 · RBAC ENFORCED
          </span>
        </div>

        <section className="rounded-[12px] border border-[var(--border)] bg-[var(--card)] p-6 shadow-sm sm:p-8">
          <div className="flex items-start gap-4">
            <div className="grid size-12 shrink-0 place-items-center rounded-[12px] border border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-fg)]">
              <ShieldAlert className="size-6" aria-hidden />
            </div>
            <div className="min-w-0 space-y-1.5">
              <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--fg)] sm:text-3xl">
                Administrator Access Required
              </h1>
              <p className="text-[14px] leading-relaxed text-[var(--muted-foreground)]">
                The route{" "}
                <code className="rounded bg-[var(--surface-low)] px-1.5 py-0.5 font-mono text-[12px] text-[var(--fg)]">
                  {attemptedPath || "/admin"}
                </code>{" "}
                is restricted to verified DSP platform administrators. Standard
                research accounts and paid commercial plans (Research, Professional,
                Enterprise) do not grant administrative privileges.
              </p>
            </div>
          </div>

          {/* Account Verification Summary */}
          <div className="mt-6 grid gap-3 rounded-[10px] border border-[var(--border)] bg-[var(--surface-low)] p-4 sm:grid-cols-2">
            <div>
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted-foreground)]">
                Current Session
              </p>
              <p className="mt-1 flex items-center gap-1.5 text-[13px] font-bold text-[var(--fg)]">
                <UserCheck className="size-3.5 text-[var(--accent)]" aria-hidden />
                {user?.displayName || "Unauthenticated Visitor"}
              </p>
              <p className="font-mono text-[11px] text-[var(--muted-foreground)]">
                {user?.email || "No verified email"}
              </p>
            </div>
            <div>
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--muted-foreground)]">
                Verified Role Claim
              </p>
              <p className="mt-1 flex items-center gap-1.5 text-[13px] font-bold text-[var(--fg)]">
                <KeyRound className="size-3.5 text-[var(--dsp-gold)]" aria-hidden />
                {currentRoleLabel}
              </p>
              <p className="font-mono text-[11px] text-[var(--muted-foreground)]">
                Required: administrator / super_admin
              </p>
            </div>
          </div>

          {/* Governance Access Request Form */}
          <form onSubmit={handleRequestAccess} className="mt-6 space-y-3 border-t border-[var(--border)] pt-5">
            <label
              htmlFor="admin-access-reason"
              className="block text-[13px] font-bold text-[var(--fg)]"
            >
              Need operational console access? Submit a governed elevation request
            </label>
            <textarea
              id="admin-access-reason"
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Briefly state your operational responsibility and team…"
              className="w-full rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[13px] text-[var(--fg)] placeholder:text-[var(--muted-foreground)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/20"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="submit"
                disabled={requestState === "submitting" || !reason.trim()}
                className="inline-flex items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface-low)] px-4 py-2 text-[13px] font-bold text-[var(--fg)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {requestState === "submitting"
                  ? "Submitting request…"
                  : "Request Administrator Review"}
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href="/dashboard"
                  className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#14243B] px-4 py-2 text-[13px] font-bold text-white transition-colors hover:bg-[#1e3454] dark:bg-[#B7C7E5] dark:text-[#031427]"
                >
                  <ArrowLeft className="size-3.5" aria-hidden />
                  Return to Research Workspace
                </Link>
                {!session && (
                  <Link
                    href="/login?next=/admin"
                    className="inline-flex items-center rounded-[8px] border border-[var(--border)] px-3.5 py-2 text-[13px] font-bold text-[var(--fg)] hover:border-[var(--accent)]"
                  >
                    Switch Account
                  </Link>
                )}
              </div>
            </div>

            {serverNote && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface-low)] p-3 text-[12px] text-[var(--fg)]"
              >
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[var(--accent)]" aria-hidden />
                <span>{serverNote}</span>
              </div>
            )}
          </form>
        </section>
      </div>
    </div>
  );
}
