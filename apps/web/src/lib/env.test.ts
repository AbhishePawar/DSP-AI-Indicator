import { describe, expect, it } from "vitest";

import {
  LOCAL_API_BASE_URL,
  resolveApiBaseUrl,
  SAME_ORIGIN_API_BASE_URL,
  buildApiUrl,
} from "./env";

describe("resolveApiBaseUrl", () => {
  it("honors a configured public API URL and strips a trailing slash", () => {
    expect(resolveApiBaseUrl("https://api.example.com/api/v1/", true)).toBe(
      "https://api.example.com/api/v1",
    );
    expect(resolveApiBaseUrl("https://api.example.com/api/v1", false)).toBe(
      "https://api.example.com/api/v1",
    );
  });

  it("normalizes base URL configured without /api/v1 by appending exactly one /api/v1", () => {
    expect(resolveApiBaseUrl("https://dspaiindicator.com", true)).toBe(
      "https://dspaiindicator.com/api/v1",
    );
    expect(resolveApiBaseUrl("https://dspaiindicator.com/", false)).toBe(
      "https://dspaiindicator.com/api/v1",
    );
  });

  it("prevents duplicated /api/v1 when base URL already includes it", () => {
    expect(resolveApiBaseUrl("https://dspaiindicator.com/api/v1", true)).toBe(
      "https://dspaiindicator.com/api/v1",
    );
    expect(resolveApiBaseUrl("https://dspaiindicator.com/api/v1/", false)).toBe(
      "https://dspaiindicator.com/api/v1",
    );
  });

  it("falls back to the same-origin path in a deployed browser when unset", () => {
    expect(resolveApiBaseUrl(undefined, true)).toBe(SAME_ORIGIN_API_BASE_URL);
    expect(resolveApiBaseUrl("", true)).toBe(SAME_ORIGIN_API_BASE_URL);
    expect(resolveApiBaseUrl("   ", true)).toBe(SAME_ORIGIN_API_BASE_URL);
  });

  it("falls back to the local dev server off the browser when unset", () => {
    expect(resolveApiBaseUrl(undefined, false)).toBe(LOCAL_API_BASE_URL);
    expect(resolveApiBaseUrl("", false)).toBe(LOCAL_API_BASE_URL);
  });
});

describe("buildApiUrl", () => {
  it("constructs URL with exactly one /api/v1 prefix regardless of path leading slash", () => {
    const url1 = buildApiUrl("/market/quote", "https://dspaiindicator.com");
    expect(url1).toBe("https://dspaiindicator.com/api/v1/market/quote");

    const url2 = buildApiUrl("market/quote", "https://dspaiindicator.com");
    expect(url2).toBe("https://dspaiindicator.com/api/v1/market/quote");
  });

  it("prevents duplicated /api/v1 when path itself already starts with /api/v1", () => {
    const url = buildApiUrl("/api/v1/market/quote", "https://dspaiindicator.com/api/v1");
    expect(url).toBe("https://dspaiindicator.com/api/v1/market/quote");

    const url2 = buildApiUrl("api/v1/market/quote", "https://dspaiindicator.com");
    expect(url2).toBe("https://dspaiindicator.com/api/v1/market/quote");
  });

  it("normalizes relative same-origin paths correctly", () => {
    const url = buildApiUrl("/auth/enterprise/login", "/api/v1");
    expect(url).toBe("/api/v1/auth/enterprise/login");
  });
});

describe("isolated development preview and port-8000 conflict isolation", () => {
  it("detects only loopback port-8000 URLs", async () => {
    const { isLoopbackPort8000Url } = await import("./env");
    expect(isLoopbackPort8000Url("http://127.0.0.1:8000/api/v1")).toBe(true);
    expect(isLoopbackPort8000Url("http://localhost:8000/api/v1/")).toBe(true);
    expect(isLoopbackPort8000Url("http://127.0.0.1:8000")).toBe(true);
    expect(isLoopbackPort8000Url("http://127.0.0.1:8001/api/v1")).toBe(false);
    expect(isLoopbackPort8000Url("https://dspaiindicator.com/api/v1")).toBe(false);
    expect(isLoopbackPort8000Url("/api/v1")).toBe(false);
  });

  it("enables isolated dev preview override only outside production and never over explicit external backends", async () => {
    const { isIsolatedDevPreviewOverride, LOCAL_PREVIEW_API_BASE_URL } = await import("./env");

    // Colliding loopback port 8000 in dev preview → isolated
    expect(
      isIsolatedDevPreviewOverride("http://127.0.0.1:8000/api/v1", "true", "development", ""),
    ).toBe(true);
    expect(
      resolveApiBaseUrl("http://127.0.0.1:8000/api/v1", true, { isolatedPreview: true }),
    ).toBe(SAME_ORIGIN_API_BASE_URL);
    expect(
      resolveApiBaseUrl("http://127.0.0.1:8000/api/v1", false, { isolatedPreview: true }),
    ).toBe(LOCAL_PREVIEW_API_BASE_URL);

    // Production builds must never activate isolated preview override
    expect(
      isIsolatedDevPreviewOverride("http://127.0.0.1:8000/api/v1", "true", "production", ""),
    ).toBe(false);

    // Non-8000 local FastAPI or staging/production backend always takes precedence
    expect(
      isIsolatedDevPreviewOverride("http://127.0.0.1:8001/api/v1", "true", "development", ""),
    ).toBe(false);
    expect(
      isIsolatedDevPreviewOverride("https://staging.dspaiindicator.com/api/v1", "true", "development", ""),
    ).toBe(false);
    expect(
      isIsolatedDevPreviewOverride("http://127.0.0.1:8000/api/v1", "true", "development", "http://127.0.0.1:8001"),
    ).toBe(false);
    expect(
      resolveApiBaseUrl("https://staging.dspaiindicator.com/api/v1", true, { isolatedPreview: true }),
    ).toBe("https://staging.dspaiindicator.com/api/v1");
  });
});

