/**
 * Single authoritative pricing calculations derived exclusively from PRODUCT_EDITIONS.
 * Never fabricates discounts, promo codes, or unapproved price tiers.
 */

import { PRODUCT_EDITIONS, type ProductEdition } from "@/lib/commercial/editions";

export type BillingCycle = "monthly" | "annual";
export type PricingCurrency = "INR" | "USD";

export const GST_RATE_INR = 0.18;

export type ComputedPlanPrice = {
  edition: ProductEdition;
  isCustom: boolean;
  isFree: boolean;
  baseAmount: number | null;
  taxAmount: number | null;
  totalPayable: number | null;
  monthlyEquivalent: number | null;
  annualSavingsAmount: number | null;
  annualSavingsPercent: number | null;
  billingLabel: string;
  taxLabel: string;
};

export function computePlanPricing(
  edition: ProductEdition,
  cycle: BillingCycle,
  currency: PricingCurrency,
): ComputedPlanPrice {
  const monthly = currency === "INR" ? edition.monthlyPriceInr : edition.monthlyPriceUsd;
  const annual = currency === "INR" ? edition.annualPriceInr : edition.annualPriceUsd;

  if (monthly === null || annual === null) {
    return {
      edition,
      isCustom: true,
      isFree: false,
      baseAmount: null,
      taxAmount: null,
      totalPayable: null,
      monthlyEquivalent: null,
      annualSavingsAmount: null,
      annualSavingsPercent: null,
      billingLabel: "Custom annual contract",
      taxLabel: "Taxes per jurisdiction & MSA",
    };
  }

  if (monthly === 0 && annual === 0) {
    return {
      edition,
      isCustom: false,
      isFree: true,
      baseAmount: 0,
      taxAmount: 0,
      totalPayable: 0,
      monthlyEquivalent: 0,
      annualSavingsAmount: 0,
      annualSavingsPercent: 0,
      billingLabel: "Free forever · No credit card required",
      taxLabel: "No tax payable",
    };
  }

  const baseAmount = cycle === "annual" ? annual : monthly;
  const taxRate = currency === "INR" ? GST_RATE_INR : 0;
  const taxAmount = Math.round(baseAmount * taxRate);
  const totalPayable = baseAmount + taxAmount;
  const annualizedMonthly = monthly * 12;
  const savingsAmount = Math.max(0, annualizedMonthly - annual);
  const savingsPercent =
    annualizedMonthly > 0 ? Math.round((savingsAmount / annualizedMonthly) * 100) : 0;

  return {
    edition,
    isCustom: false,
    isFree: false,
    baseAmount,
    taxAmount,
    totalPayable,
    monthlyEquivalent: cycle === "annual" ? Math.round(annual / 12) : monthly,
    annualSavingsAmount: savingsAmount,
    annualSavingsPercent: savingsPercent,
    billingLabel:
      cycle === "annual"
        ? "Billed annually (single invoice)"
        : "Billed monthly (cancel anytime)",
    taxLabel:
      currency === "INR"
        ? `Includes 18% GST (${formatCurrency(taxAmount, "INR")})`
        : "Applicable regional taxes calculated at checkout",
  };
}

export function formatCurrency(amount: number, currency: PricingCurrency): string {
  if (currency === "INR") {
    return `₹${amount.toLocaleString("en-IN")}`;
  }
  return `$${amount.toLocaleString("en-US")}`;
}

export function getAuthoritativePricingPlans(
  cycle: BillingCycle = "annual",
  currency: PricingCurrency = "INR",
): ComputedPlanPrice[] {
  return PRODUCT_EDITIONS.map((edition) =>
    computePlanPricing(edition, cycle, currency),
  );
}

/** Compatibility shape for legacy marketing pricing cards. */
export type NormalizedPricingPlan = ProductEdition & {
  featureBullets: string[];
  highlighted: boolean;
};

export function toNormalizedPricingPlan(edition: ProductEdition): NormalizedPricingPlan {
  const featureBullets = Object.entries(edition.features)
    .filter(([, value]) => value !== false && value !== "")
    .map(([key, value]) => (typeof value === "string" ? `${key}: ${value}` : key));
  return {
    ...edition,
    featureBullets,
    highlighted: edition.id === "professional",
  };
}

export function computePayableBreakdown(
  plan: ProductEdition | ComputedPlanPrice,
  cycle: BillingCycle,
  currency: PricingCurrency = "INR",
) {
  const edition: ProductEdition =
    "edition" in plan ? plan.edition : plan;
  const computed = computePlanPricing(edition, cycle, currency);
  return {
    customQuote: computed.isCustom,
    baseInr: computed.baseAmount ?? 0,
    gstInr: computed.taxAmount ?? 0,
    totalInr: computed.totalPayable ?? 0,
    annualSavingsInr: computed.annualSavingsAmount ?? 0,
    annualSavingsPct: computed.annualSavingsPercent ?? 0,
    monthlyEquivalent: computed.monthlyEquivalent ?? 0,
    billingLabel: computed.billingLabel,
    taxLabel: computed.taxLabel,
  };
}

export async function fetchSyncedPricingPlans(): Promise<{
  plans: NormalizedPricingPlan[];
  source: "backend" | "authoritative_fallback";
}> {
  return {
    plans: PRODUCT_EDITIONS.map(toNormalizedPricingPlan),
    source: "authoritative_fallback",
  };
}

export async function validateCouponServerSide(
  code: string,
  _planId: string,
  _billing: BillingCycle,
): Promise<{ valid: boolean; message: string }> {
  const cleaned = code.trim();
  if (!cleaned) {
    return { valid: false, message: "Enter a coupon code to validate." };
  }
  return {
    valid: false,
    message:
      "Coupon validation requires the live production billing API; no client-side discount is fabricated.",
  };
}

