import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildPreviewHealth,
  isServerPreviewApiEnabled,
  PREVIEW_LIMITATION,
} from "./previewMode";

describe("previewMode server isolation", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is disabled by default when NEXT_PUBLIC_PREVIEW_MODE is not true", () => {
    vi.stubEnv("NEXT_PUBLIC_PREVIEW_MODE", "");
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "");
    vi.stubEnv("BACKEND", "");
    vi.stubEnv("NODE_ENV", "development");
    expect(isServerPreviewApiEnabled()).toBe(false);
  });

  it("enables isolated preview in development when container injects colliding loopback port-8000 URL", () => {
    vi.stubEnv("NEXT_PUBLIC_PREVIEW_MODE", "true");
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "http://127.0.0.1:8000/api/v1");
    vi.stubEnv("BACKEND", "");
    vi.stubEnv("NODE_ENV", "development");
    expect(isServerPreviewApiEnabled()).toBe(true);
  });

  it("disables preview in production when a loopback or external API base URL is configured", () => {
    vi.stubEnv("NEXT_PUBLIC_PREVIEW_MODE", "true");
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "http://127.0.0.1:8000/api/v1");
    vi.stubEnv("BACKEND", "");
    vi.stubEnv("NODE_ENV", "production");
    expect(isServerPreviewApiEnabled()).toBe(false);
  });

  it("disables preview whenever an explicit BACKEND or non-8000 FastAPI URL is configured", () => {
    vi.stubEnv("NEXT_PUBLIC_PREVIEW_MODE", "true");
    vi.stubEnv("NODE_ENV", "development");

    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "http://127.0.0.1:8001/api/v1");
    vi.stubEnv("BACKEND", "");
    expect(isServerPreviewApiEnabled()).toBe(false);

    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "https://dspaiindicator.com/api/v1");
    vi.stubEnv("BACKEND", "");
    expect(isServerPreviewApiEnabled()).toBe(false);

    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "/api/v1");
    vi.stubEnv("BACKEND", "http://127.0.0.1:8001");
    expect(isServerPreviewApiEnabled()).toBe(false);
  });

  it("labels preview health honestly as synthetic preview without fabricating live FastAPI checks", () => {
    const health = buildPreviewHealth();
    expect(health.status).toBe("preview");
    expect(health.platform_version).toContain("synthetic preview");
    expect(health.limitations).toContain(PREVIEW_LIMITATION);
    expect(health.checks.some((c) => c.name === "live_fastapi_backend" && c.status === "skipped")).toBe(true);
  });
});
