import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";
import bundleAnalyzer from "@next/bundle-analyzer";

const appRoot = path.dirname(fileURLToPath(import.meta.url));
// Unique namespace per dev server boot so browsers never reuse stale unhashed
// dev chunks from prior sessions (even behind aggressive iframe/proxy caches).
const devChunkNamespace =
  process.env.NODE_ENV === "production"
    ? ""
    : `dev-${Date.now().toString(36)}`;

/**
 * Web 2.0.0-rc.1 — security headers (EPS-003 / EPIC-019A).
 * CSP is issued per-request from src/middleware.ts (nonce; no static
 * script-src 'unsafe-inline'/'unsafe-eval' in production). See CSP_REVIEW.md.
 *
 * EPIC-010 / GA-003 — set ANALYZE=true to emit webpack-bundle-analyzer reports
 * (npm run analyze). Quality tooling only; no product behaviour change.
 */
const withBundleAnalyzer = bundleAnalyzer({
  enabled: process.env.ANALYZE === "true",
});

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  compress: true,
  productionBrowserSourceMaps: false,
  output: "standalone",
  // The AI Studio / Cloud Run preview iframe serves the app from multi-level *.region.run.app subdomains.
  allowedDevOrigins: [
    "localhost",
    "127.0.0.1",
    "identify-gaps-list.v0.build",
    "*.run.app",
    "**.run.app",
    "**.google.com",
    "**.googleusercontent.com",
  ],
  webpack(config, { dev, isServer }) {
    if (dev && !isServer && devChunkNamespace && config.output) {
      if (
        typeof config.output.filename === "string" &&
        config.output.filename.startsWith("static/chunks/")
      ) {
        config.output.filename = config.output.filename.replace(
          /^static\/chunks\//,
          `static/chunks/${devChunkNamespace}/`,
        );
      }
      if (
        typeof config.output.chunkFilename === "string" &&
        config.output.chunkFilename.startsWith("static/chunks/")
      ) {
        config.output.chunkFilename = config.output.chunkFilename.replace(
          /^static\/chunks\//,
          `static/chunks/${devChunkNamespace}/`,
        );
      }
    }
    return config;
  },
  // Keep preview and production resolution rooted at this app instead of
  // inferring a parent monorepo root from unrelated lockfiles.
  turbopack: {
    root: appRoot,
  },
  // Pin tracing to this app. A leftover empty repo-root package-lock.json
  // otherwise makes Next infer the workspace root as the repository root,
  // emitting .next/standalone/apps/web/server.js instead of
  // .next/standalone/server.js (the path Playwright and the frontend
  // Dockerfile both use).
  outputFileTracingRoot: appRoot,
  // P7.3 — tree-shake heavy UI kits without changing product behaviour
  async rewrites() {
    const explicitBackend = (process.env.BACKEND || "").trim();
    const publicApiBase = (process.env.NEXT_PUBLIC_API_BASE_URL || "").trim();
    const isLoopbackPort8000 =
      /^https?:\/\/(?:127\.0\.0\.1|localhost):8000(?:\/api(?:\/v1)?)?\/?$/i.test(
        publicApiBase,
      );
    const isIsolatedDevPreview =
      process.env.NEXT_PUBLIC_PREVIEW_MODE === "true" &&
      process.env.NODE_ENV !== "production" &&
      !explicitBackend &&
      (!publicApiBase || publicApiBase.startsWith("/") || isLoopbackPort8000);

    if (isIsolatedDevPreview) return [];

    const configuredBackend = explicitBackend || publicApiBase;
    if (!configuredBackend || configuredBackend.startsWith("/")) return [];

    const withProtocol = `${/^https?:\/\//i.test(configuredBackend) ? "" : "https://"}${configuredBackend}`.replace(/\/+$/, "");
    let backendBase = withProtocol;
    while (backendBase.endsWith("/api/v1/api/v1")) {
      backendBase = backendBase.slice(0, -"/api/v1".length);
    }
    if (!backendBase.endsWith("/api/v1")) {
      backendBase = backendBase.endsWith("/api")
        ? `${backendBase}/v1`
        : `${backendBase}/api/v1`;
    }
    return [{ source: "/api/v1/:path*", destination: `${backendBase}/:path*` }];
  },
  experimental: {
    optimizePackageImports: ["lucide-react"],
    reactDebugChannel: false,
    webpackMemoryOptimizations: true,
  },
  headers: async () => [
    ...(process.env.NODE_ENV === "production"
      ? [
          {
            source: "/_next/static/:path*",
            headers: [
              {
                key: "Cache-Control",
                value: "public, max-age=31536000, immutable",
              },
            ],
          },
        ]
      : [
          {
            source: "/_next/static/:path*",
            headers: [
              {
                key: "Cache-Control",
                value: "no-store, no-cache, must-revalidate, max-age=0",
              },
            ],
          },
          {
            source: "/((?!_next/|api/).*)",
            headers: [
              {
                key: "Clear-Site-Data",
                value: '"cache"',
              },
            ],
          },
        ]),
    {
      source: "/:path*",
      headers: [
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        {
          key: "Permissions-Policy",
          value: "camera=(), microphone=(), geolocation=()",
        },
        // Edge (Caddy) is primary HSTS; app-level header for direct access / defense in depth (P7.0).
        {
          key: "Strict-Transport-Security",
          value: "max-age=31536000; includeSubDomains",
        },
      ],
    },
  ],
};

export default withBundleAnalyzer(nextConfig);
