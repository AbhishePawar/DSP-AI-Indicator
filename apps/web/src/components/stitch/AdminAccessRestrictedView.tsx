"use client";

import { ArrowLeft, Home, Lock, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { useAuth } from "@/lib/auth/AuthProvider";

export function AdminAccessRestrictedView({
  attemptedPath,
}: {
  attemptedPath?: string;
}) {
  const router = useRouter();
  const { user, session } = useAuth();

  const currentRoleLabel =
    session?.authMethod === "preview"
      ? "Synthetic Preview Analyst (Non-Admin)"
      : user?.roles?.join(", ") || session?.role || "Standard Investor";

  return (
    <section
      data-testid="admin-access-restricted"
      className="mx-auto flex min-h-[72vh] w-full max-w-[680px] flex-col items-center justify-center px-4 py-12"
    >
      <div className="w-full rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-8 shadow-[var(--shadow-md)]">
        <div className="flex items-start gap-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-[12px] border border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-fg)]">
            <ShieldAlert className="size-6" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--danger-fg)]">
              HTTP 403 · Restricted Administration Surface
            </p>
            <h1 className="mt-1 font-display text-[28px] font-semibold leading-tight text-[var(--fg)]">
              Platform Administrator Access Required
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">
              This route is restricted to verified DSP AI Indicator platform
              administrators. Commercial subscription tiers (Research, Professional,
              Enterprise) and preview sessions do not grant control-plane privileges.
            </p>
          </div>
        </div>

        <div className="mt-6 grid gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--surface-2)] p-4 text-xs sm:grid-cols-2">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">
              Active Account
            </p>
            <p className="mt-1 font-semibold text-[var(--fg)]">
              {user?.displayName || "Unauthenticated Visitor"}
            </p>
            {user?.email ? (
              <p className="font-mono text-[11px] text-[var(--muted)]">{user.email}</p>
            ) : null}
          </div>
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">
              Assigned Privilege Scope
            </p>
            <p className="mt-1 font-mono font-semibold text-[var(--fg)]">
              {currentRoleLabel}
            </p>
            {attemptedPath ? (
              <p className="mt-0.5 font-mono text-[11px] text-[var(--muted)]">
                Target: {attemptedPath}
              </p>
            ) : null}
          </div>
        </div>

        <div className="mt-4 flex items-start gap-2.5 rounded-[8px] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-xs text-[var(--muted)]">
          <Lock className="mt-0.5 size-3.5 shrink-0 text-[var(--accent)]" aria-hidden />
          <span>
            Server-side authorization policies enforce this boundary independently of
            client navigation. Contact your DSP platform administrator if you require
            elevated operational access.
          </span>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Link
            href="/dashboard"
            data-testid="restricted-return-dashboard"
            className="inline-flex min-h-10 items-center gap-2 rounded-[8px] bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-[var(--on-primary)] transition-opacity duration-[120ms] ease-out hover:opacity-90"
          >
            <Home className="size-4" aria-hidden />
            <span>Return to Research Home</span>
          </Link>
          <button
            type="button"
            onClick={() => router.back()}
            className="inline-flex min-h-10 items-center gap-2 rounded-[8px] border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold text-[var(--fg)] transition-colors duration-[120ms] ease-out hover:border-[var(--accent)]"
          >
            <ArrowLeft className="size-4" aria-hidden />
            <span>Go Back</span>
          </button>
          <Link
            href="/settings"
            className="inline-flex min-h-10 items-center rounded-[8px] px-3 py-2 text-sm font-semibold text-[var(--accent)] hover:underline"
          >
            Account Settings
          </Link>
        </div>
      </div>
    </section>
  );
}
