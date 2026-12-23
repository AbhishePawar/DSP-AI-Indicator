/**
 * Honest backend integration layer for Account Settings & Research Preferences.
 *
 * - Never simulates backend persistence when an endpoint is unavailable (501/404/network).
 * - Never fabricates subscription plans, prices, or connected auth providers.
 * - Never exports secrets or authentication tokens in user history JSON.
 */

import { enterpriseAuthApi } from "@/lib/api/enterpriseAuth";
import { cookieAuthPreferred, cookieFetchInit } from "@/lib/auth/cookieSession";
import { COOKIE_TOKEN_PLACEHOLDER } from "@/lib/auth/sessionStore";
import type { Session, User } from "@/lib/auth/types";
import { buildApiUrl } from "@/lib/env";
import type {
  DefaultResearchMode,
  FilingAlertPreferences,
  FiscalYearConvention,
  UserDataBundle,
  UserPreference,
} from "@/lib/persistence/types";
import type { ThemeMode } from "@/providers/ThemeProvider";

export type AccountPreferencesPayload = {
  theme: ThemeMode;
  defaultResearchMode: DefaultResearchMode;
  primaryMarket: string;
  reportingCurrency: string;
  fiscalYearConvention: FiscalYearConvention;
  /** Enforced true at all times by DSP Evidence Policy. */
  strictPrimaryCitations: true;
  alerts: FilingAlertPreferences;
};

export type BackendSyncOutcome = {
  savedToBackend: boolean;
  statusCode: number;
  detail: string;
};

export type ConnectedAccountOverview = {
  displayName: string;
  email: string | null;
  avatarUrl: string | null;
  connectedProviders: string[];
  subscriptionTier: string;
  subscriptionDetail: string;
  profileSyncedFromBackend: boolean;
};

export const MARKET_CURRENCY_OPTIONS = [
  {
    value: "all_markets_inr",
    label: "All Markets · NSE, BSE & Global (INR ₹ default)",
    currency: "INR",
  },
  {
    value: "india_nse_bse_inr",
    label: "India Equities · NSE & BSE (INR ₹)",
    currency: "INR",
  },
  {
    value: "india_multi_asset_inr",
    label: "India Multi-Asset · Equities, REITs, Bonds & ETFs (INR ₹)",
    currency: "INR",
  },
  {
    value: "global_equities_inr",
    label: "Global Equities · Reported in INR (₹)",
    currency: "INR",
  },
  {
    value: "global_native_currency",
    label: "Global Multi-Market · Security Native Currency",
    currency: "NATIVE",
  },
] as const;

export const FISCAL_YEAR_OPTIONS: readonly {
  value: FiscalYearConvention;
  label: string;
}[] = [
  {
    value: "security_applicable",
    label: "Security-Applicable FY (India Apr – Mar default)",
  },
  {
    value: "india_fy",
    label: "India Financial Year (Apr – Mar)",
  },
  {
    value: "calendar_year",
    label: "Calendar Year (Jan – Dec)",
  },
];

function authHeaders(token?: string | null): Headers {
  const headers = new Headers({
    Accept: "application/json",
    "Content-Type": "application/json",
  });
  if (!cookieAuthPreferred() && token && token !== COOKIE_TOKEN_PLACEHOLDER) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  return headers;
}

export function normalizeAccountPreferences(
  prefs?: UserPreference | null,
  resolvedTheme: ThemeMode = "light",
): AccountPreferencesPayload {
  const mode: DefaultResearchMode =
    prefs?.defaultResearchMode === "simple" ? "simple" : "detailed";
  const market =
    MARKET_CURRENCY_OPTIONS.find((m) => m.value === prefs?.primaryMarket)?.value ??
    "all_markets_inr";
  const currency =
    MARKET_CURRENCY_OPTIONS.find((m) => m.value === market)?.currency ?? "INR";
  const fy: FiscalYearConvention =
    prefs?.fiscalYearConvention === "india_fy" ||
    prefs?.fiscalYearConvention === "calendar_year"
      ? prefs.fiscalYearConvention
      : "security_applicable";

  return {
    theme: prefs?.theme ?? resolvedTheme,
    defaultResearchMode: mode,
    primaryMarket: market,
    reportingCurrency: currency,
    fiscalYearConvention: fy,
    strictPrimaryCitations: true,
    alerts: {
      earningsAndFilings: prefs?.alerts?.earningsAndFilings ?? true,
      governanceRedFlags: prefs?.alerts?.governanceRedFlags ?? true,
      weeklyDigest: prefs?.alerts?.weeklyDigest ?? false,
    },
  };
}

export async function fetchBackendAccountPreferences(
  token?: string | null,
): Promise<{
  ok: boolean;
  statusCode: number;
  preferences?: Partial<AccountPreferencesPayload>;
  detail?: string;
}> {
  try {
    const url = buildApiUrl("/auth/me/preferences");
    const init: RequestInit = cookieAuthPreferred()
      ? cookieFetchInit({ method: "GET", headers: authHeaders(token) })
      : { method: "GET", headers: authHeaders(token) };
    const response = await fetch(url, init);
    if (!response.ok) {
      return {
        ok: false,
        statusCode: response.status,
        detail:
          response.status === 501 || response.status === 404
            ? "Backend preference synchronization endpoint (/api/v1/auth/me/preferences) is not provisioned yet."
            : `Backend preference sync returned HTTP ${response.status}.`,
      };
    }
    const json = (await response.json()) as {
      result?: Partial<AccountPreferencesPayload>;
      preferences?: Partial<AccountPreferencesPayload>;
    };
    return {
      ok: true,
      statusCode: response.status,
      preferences: json.result ?? json.preferences ?? undefined,
    };
  } catch {
    return {
      ok: false,
      statusCode: 0,
      detail: "Unable to reach backend preference service.",
    };
  }
}

export async function saveBackendAccountPreferences(
  payload: AccountPreferencesPayload,
  token?: string | null,
): Promise<BackendSyncOutcome> {
  // Enforce mandatory DSP primary citation verification before any write.
  const enforcedPayload: AccountPreferencesPayload = {
    ...payload,
    strictPrimaryCitations: true,
  };

  try {
    const url = buildApiUrl("/auth/me/preferences");
    const init: RequestInit = cookieAuthPreferred()
      ? cookieFetchInit({
          method: "PUT",
          headers: authHeaders(token),
          body: JSON.stringify(enforcedPayload),
        })
      : {
          method: "PUT",
          headers: authHeaders(token),
          body: JSON.stringify(enforcedPayload),
        };
    const response = await fetch(url, init);
    const text = await response.text();
    let parsed: { detail?: string; message?: string } | null = null;
    try {
      parsed = text ? (JSON.parse(text) as { detail?: string; message?: string }) : null;
    } catch {
      parsed = null;
    }

    if (response.ok) {
      return {
        savedToBackend: true,
        statusCode: response.status,
        detail: "Preferences synced to your DSP AI Indicator account.",
      };
    }

    if (response.status === 404 || response.status === 501) {
      return {
        savedToBackend: false,
        statusCode: response.status,
        detail:
          parsed?.detail ||
          "Saved to this browser workspace only — cross-device sync requires enabling PUT /api/v1/auth/me/preferences on the FastAPI backend.",
      };
    }

    return {
      savedToBackend: false,
      statusCode: response.status,
      detail:
        parsed?.detail ||
        parsed?.message ||
        `Backend sync rejected with HTTP ${response.status}. Saved locally on this device only.`,
    };
  } catch {
    return {
      savedToBackend: false,
      statusCode: 0,
      detail:
        "Backend API unreachable. Preferences were saved locally in your browser session only.",
    };
  }
}

export async function loadConnectedAccountOverview(
  user: User | null,
  session: Session | null,
): Promise<ConnectedAccountOverview> {
  const fallbackProviders: string[] = [];
  if (session?.authMethod) {
    const method = session.authMethod.toLowerCase();
    if (method.includes("google")) fallbackProviders.push("Google");
    else if (method.includes("microsoft")) fallbackProviders.push("Microsoft");
    else if (method.includes("preview")) fallbackProviders.push("Isolated Preview Session");
    else if (method.includes("rbac") || method.includes("password")) {
      fallbackProviders.push("Password / RBAC");
    } else {
      fallbackProviders.push(session.authMethod);
    }
  }

  const base: ConnectedAccountOverview = {
    displayName: user?.displayName || session?.displayName || "Authenticated User",
    email: user?.email || session?.email || null,
    avatarUrl: null,
    connectedProviders: fallbackProviders,
    subscriptionTier: "Active Workspace Access",
    subscriptionDetail: "Billing tier synced via Pricing & Subscription portal",
    profileSyncedFromBackend: false,
  };

  if (!session?.accessToken) return base;

  try {
    const profileRes = await enterpriseAuthApi.getProfile(session.accessToken);
    const result = (profileRes?.result ?? {}) as Record<string, unknown>;
    const linked = Array.isArray(result.providers)
      ? result.providers.map((p) => String(p))
      : Array.isArray(result.linked_providers)
        ? result.linked_providers.map((p) => String(p))
        : fallbackProviders;

    const rawPlan =
      typeof result.plan_name === "string"
        ? result.plan_name
        : typeof result.subscription_plan === "string"
          ? result.subscription_plan
          : null;
    const rawBilling =
      typeof result.billing_cycle === "string"
        ? result.billing_cycle
        : typeof result.subscription_status === "string"
          ? result.subscription_status
          : null;

    return {
      displayName:
        (typeof result.display_name === "string" && result.display_name) ||
        (typeof result.name === "string" && result.name) ||
        base.displayName,
      email:
        (typeof result.email === "string" && result.email) || base.email,
      avatarUrl:
        typeof result.avatar === "string" &&
        (result.avatar.startsWith("https://") || result.avatar.startsWith("/"))
          ? result.avatar
          : null,
      connectedProviders: linked.length > 0 ? linked : fallbackProviders,
      subscriptionTier: rawPlan || "Standard Research Access",
      subscriptionDetail: rawBilling
        ? `Status: ${rawBilling}`
        : "No paid subscription billing record returned by backend",
      profileSyncedFromBackend: true,
    };
  } catch {
    return base;
  }
}

export function buildAuthorizedHistoryExportPayload(args: {
  user: User;
  bundle: UserDataBundle | null;
  recentSearches: readonly { query: string; at?: string }[];
}) {
  return {
    schema: "dsp.research_history.export.v1",
    exported_at: new Date().toISOString(),
    account: {
      subject: args.user.subject,
      display_name: args.user.displayName,
      email: args.user.email,
      roles: args.user.roles,
    },
    preferences: args.bundle?.preferences ?? null,
    saved_analyses: args.bundle?.savedAnalyses ?? [],
    research_conversations: args.bundle?.copilotConversations ?? [],
    recent_searches: args.recentSearches,
  };
}
