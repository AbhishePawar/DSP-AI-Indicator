/**
 * @vitest-environment jsdom
 *
 * Public /register — StitchPricingAuthPage registration surface.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { ThemeProvider } from "@/providers/ThemeProvider";

const oauthBeginMock = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => "/register",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
}));

vi.mock("@/lib/auth/AuthProvider", () => ({
  useAuth: () => ({
    status: "unauthenticated",
    session: null,
    user: null,
    login: vi.fn(),
  }),
}));

vi.mock("@/lib/api/enterpriseAuth", () => ({
  enterpriseAuthApi: {
    oauthBegin: (...args: unknown[]) => oauthBeginMock(...args),
  },
}));

afterEach(() => cleanup());

describe("Register page", () => {
  beforeEach(() => {
    oauthBeginMock.mockReset();
  });

  it("renders Google OAuth and account registration controls", async () => {
    const { default: RegisterPage } = await import("@/app/(auth)/register/page");
    render(
      <ThemeProvider>
        <RegisterPage />
      </ThemeProvider>,
    );

    expect(screen.getByTestId("google-oauth-button")).toBeTruthy();
    expect(screen.getByRole("button", { name: /continue with google/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /create free research account/i })).toBeTruthy();
    expect(screen.getByLabelText(/full name/i)).toBeTruthy();
    expect(screen.getByLabelText(/work or personal email/i)).toBeTruthy();
    expect(screen.getByTestId("auth-password-input")).toBeTruthy();
  });
});
