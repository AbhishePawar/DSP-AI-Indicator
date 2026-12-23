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
  cycle: BillingCycle,
  currency: PricingCurrency,
): ComputedPlanPrice[] {
  return PRODUCT_EDITIONS.map((edition) =>
    computePlanPricing(edition, cycle, currency),
  );
}
