import type { Metadata } from "next";
import { Crimson_Pro, PT_Sans, Source_Code_Pro } from "next/font/google";
import { headers } from "next/headers";

import { AppLayout } from "@/components/layout/AppLayout";
import { GlobalErrorBoundary } from "@/components/reliability/GlobalErrorBoundary";
import { OfflineBanner, SessionRecoveryProvider } from "@/components/reliability/OfflineBanner";
import { AppearanceApplicator } from "@/components/settings-workspace/AppearanceApplicator";
import { AuthProvider } from "@/lib/auth/AuthProvider";
import { env } from "@/lib/env";
import { PortfolioProvider } from "@/lib/portfolio/PortfolioProvider";
import { AIProviderContextProvider } from "@/providers/AIProviderContext";
import { MarketDataProvider } from "@/providers/MarketDataProvider";
import { NotificationProvider } from "@/providers/NotificationProvider";
import { PersistenceProvider } from "@/providers/PersistenceProvider";
import { QueryProvider } from "@/providers/QueryProvider";
import { ThemeProvider } from "@/providers/ThemeProvider";

import "./globals.css";

const marketConfig = {
  cacheTtlMs: env.marketCacheTtlMs,
  autoRefreshMs: env.marketRefreshMs,
} as const;

const display = Crimson_Pro({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-display",
  display: "swap",
});

const body = PT_Sans({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-body",
  display: "swap",
});

const mono = Source_Code_Pro({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-data",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: `${env.appName} — Complex Analysis. Made Simple.`,
    template: `%s | ${env.appName}`,
  },
  description:
    "Institutional-grade fundamental equity research, forensic accounting checks, Buffett-quality scoring, DCF valuation, and multi-asset screening powered by DSP AI Indicator.",
  openGraph: {
    title: `${env.appName} — Complex Analysis. Made Simple.`,
    description:
      "Evidence-backed financial research across equities, banks, mutual funds, ETFs, and macro regimes.",
    siteName: env.appName,
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: `${env.appName} — Complex Analysis. Made Simple.`,
    description:
      "Evidence-backed financial research, forensic accounting checks, and structured investment briefs.",
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // EPIC-019A — propagate CSP nonce from middleware for Next inline scripts.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <body
        className={`${display.variable} ${body.variable} ${mono.variable} antialiased`}
        data-csp-nonce={nonce ? "present" : "absent"}
        suppressHydrationWarning
      >
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:bg-[var(--accent)] focus:px-3 focus:py-2 focus:text-[var(--accent-fg)]"
        >
          Skip to main content
        </a>
        <ThemeProvider>
          <AppearanceApplicator />
          <QueryProvider>
            <MarketDataProvider config={marketConfig}>
              <AIProviderContextProvider>
                <NotificationProvider>
                  <AuthProvider>
                    <PersistenceProvider>
                      <PortfolioProvider>
                        <SessionRecoveryProvider>
                          <GlobalErrorBoundary>
                            <OfflineBanner />
                            <AppLayout>{children}</AppLayout>
                          </GlobalErrorBoundary>
                        </SessionRecoveryProvider>
                      </PortfolioProvider>
                    </PersistenceProvider>
                  </AuthProvider>
                </NotificationProvider>
              </AIProviderContextProvider>
            </MarketDataProvider>
          </QueryProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
