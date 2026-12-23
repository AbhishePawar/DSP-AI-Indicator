import { describe, expect, it } from "vitest";

import {
  filterComparisonRows,
  resolveComparisonSecurity,
} from "@/lib/analysis/comparisonHelpers";
import { hasPlatformAdminAccess, isRestrictedAdminPath } from "@/lib/auth/rbacPolicy";
import { isMarketingPath, isProtectedRoute } from "@/lib/auth/routeGuards";
import { PRODUCT_EDITIONS } from "@/lib/commercial/editions";
import { computePlanPricing } from "@/lib/commercial/pricingCatalog";
import { computeSectorAllocation } from "@/lib/portfolio/portfolioStorage";
import {
  createSharedReport,
  getSharedReportStatus,
  revokeSharedReport,
} from "@/lib/reports/sharedReportStore";
import {
  applyScreenerFilters,
  buildScreenerUniverse,
  DEFAULT_SCREENER_FILTERS,
} from "@/lib/screening/multiAssetScreener";

describe("DSP AI Indicator — Security, Pricing, Shared Reports, Screener & Compare Verification", () => {
  it("enforces fail-closed platform admin RBAC and never grants admin to commercial tiers or preview", () => {
    expect(hasPlatformAdminAccess(null)).toBe(false);
    expect(
      hasPlatformAdminAccess({
        role: "admin",
        roles: ["admin"],
        permissions: ["admin:all"],
        authMethod: "preview",
      }),
    ).toBe(false);
    expect(
      hasPlatformAdminAccess({
        role: "enterprise",
        roles: ["professional", "institutional"],
        permissions: ["read_research"],
        authMethod: "password",
      }),
    ).toBe(false);
    expect(
      hasPlatformAdminAccess({
        role: "platform_admin",
        roles: ["platform_admin"],
        permissions: [],
        authMethod: "password",
      }),
    ).toBe(true);

    expect(isRestrictedAdminPath("/admin")).toBe(true);
    expect(isRestrictedAdminPath("/saas")).toBe(true);
    expect(isRestrictedAdminPath("/control-center")).toBe(true);
    expect(isRestrictedAdminPath("/ops")).toBe(true);
    expect(isRestrictedAdminPath("/portal")).toBe(true);
    expect(isRestrictedAdminPath("/dashboard")).toBe(false);
  });

  it("classifies public marketing/shared routes and protected routes accurately", () => {
    expect(isMarketingPath("/")).toBe(true);
    expect(isMarketingPath("/pricing")).toBe(true);
    expect(isMarketingPath("/blog")).toBe(true);
    expect(isMarketingPath("/blog/some-article")).toBe(true);
    expect(isMarketingPath("/r/token1234567890")).toBe(true);
    expect(isProtectedRoute("/admin")).toBe(true);
    expect(isProtectedRoute("/settings")).toBe(true);
    expect(isProtectedRoute("/reports")).toBe(true);
  });

  it("derives authoritative pricing, 18% GST, and genuine annual savings from PRODUCT_EDITIONS", () => {
    const pro = PRODUCT_EDITIONS.find((e) => e.id === "professional")!;
    const monthly = computePlanPricing(pro, "monthly", "INR");
    const annual = computePlanPricing(pro, "annual", "INR");

    expect(monthly.baseAmount).toBe(499);
    expect(monthly.taxAmount).toBe(Math.round(499 * 0.18));
    expect(monthly.totalPayable).toBe(499 + Math.round(499 * 0.18));

    expect(annual.baseAmount).toBe(4999);
    expect(annual.annualSavingsAmount).toBe(499 * 12 - 4999);
    expect(annual.annualSavingsPercent).toBe(17);
  });

  it("enforces explicit consent, unguessable tokens, owner privacy, and revocation for shared reports", () => {
    expect(() =>
      createSharedReport({
        title: "Unauthorized",
        ticker: "TCS",
        companyName: "TCS",
        mode: "detailed",
        executiveSummary: "Test",
        healthScore: 80,
        consentConfirmed: false,
      }),
    ).toThrow(/consent/i);

    const created = createSharedReport({
      title: "TCS Snapshot",
      ticker: "TCS",
      companyName: "Tata Consultancy Services",
      mode: "detailed",
      executiveSummary: "Verified research snapshot.",
      healthScore: 86,
      ownerDisplayName: "Private Analyst",
      includeOwnerName: false,
      consentConfirmed: true,
    });

    expect(created.token.length).toBeGreaterThanOrEqual(20);
    expect(created.ownerDisplayName).toBeNull();

    const active = getSharedReportStatus(created.token);
    expect(active.status).toBe("ok");

    expect(revokeSharedReport(created.token)).toBe(true);
    const revoked = getSharedReportStatus(created.token);
    expect(revoked.status).toBe("revoked");
  });

  it("enforces bank vs non-bank ratio separation in screener and side-by-side comparison", () => {
    const universe = buildScreenerUniverse();
    expect(universe.length).toBeGreaterThan(0);

    const banks = applyScreenerFilters(universe, {
      ...DEFAULT_SCREENER_FILTERS,
      assetClass: "bank_nbfc",
    });
    for (const bank of banks) {
      expect(bank.debtToEquity).toBeNull();
      expect(bank.rocePct).toBeNull();
    }

    const hdfc = resolveComparisonSecurity("HDFCBANK");
    expect(hdfc.isBankOrNbfc).toBe(true);
    expect(hdfc.debtToEquity).toBeNull();
    expect(filterComparisonRows("valuation").length).toBeGreaterThan(0);
    expect(filterComparisonRows("profitability").length).toBeGreaterThan(0);
    expect(filterComparisonRows("forensic").length).toBeGreaterThan(0);
  });

  it("calculates real cost-basis sector exposure without fabricating holdings", () => {
    const alloc = computeSectorAllocation([
      {
        id: "1",
        ticker: "TCS",
        name: "TCS",
        sector: "IT Services",
        quantity: 10,
        avgCost: 3000,
        addedAt: new Date().toISOString(),
      },
      {
        id: "2",
        ticker: "HDFCBANK",
        name: "HDFC Bank",
        sector: "Banking",
        quantity: 20,
        avgCost: 1500,
        addedAt: new Date().toISOString(),
      },
    ]);
    expect(alloc).toHaveLength(2);
    expect(alloc[0]!.weightPct).toBe(50);
    expect(alloc[1]!.weightPct).toBe(50);
  });
});
