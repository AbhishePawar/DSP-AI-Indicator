/**
 * Server-only Live Primary Financial Document Retrieval & Extraction Engine.
 *
 * Retrieves and analyses actual authoritative primary documents referenced by
 * exchange & rating-agency filings (CRISIL, ICRA, CARE rating rationales,
 * BSE/NSE annual reports, quarterly results, investor presentations, transcripts,
 * corporate disclosures, and SEC EDGAR filings).
 *
 * Security & Integrity Guarantees:
 * - Strictly allowlists outbound HTTPS hosts (SSRF-safe; blocks all private, loopback,
 *   and metadata hosts).
 * - Bounded streaming PDF downloads (max 3.5 MB, 5s fetch timeout, 1.5s parse cap,
 *   max 20 pages) via `extractPdfTextBounded` (zip-bomb protected).
 * - Preserves source URLs, document identities, document types, page numbers,
 *   publication dates, and structured evidence references.
 * - Never counts `metadata_only` documents (or ASP.NET viewer shells without body text)
 *   as `analyzed`. Never fabricates metrics or prose.
 */

import { createHash } from "node:crypto";
import {
  DEFAULT_MAX_PDF_BYTES,
  DEFAULT_MAX_PDF_PAGES,
  DEFAULT_MAX_PDF_PARSE_MS,
  extractPdfTextBounded,
} from "./pdfTextExtractor";

export type FinancialDocumentType =
  | "annual_report"
  | "quarterly_result"
  | "investor_presentation"
  | "earnings_transcript"
  | "care_rating"
  | "icra_rating"
  | "crisil_rating"
  | "corporate_disclosure"
  | "sec_filing";

export type DocumentEvidenceReference = {
  document_id: string;
  page_number: number | null;
  section_hint: string;
  snippet: string;
  source_url: string;
  publication_date: string | null;
};

export type ExtractedDocumentMetrics = {
  credit_rating: string | null;
  rating_outlook: string | null;
  gnpa_pct: number | null;
  nnpa_pct: number | null;
  car_pct: number | null;
  tier1_pct: number | null;
  nim_pct: number | null;
  casa_pct: number | null;
  pcr_pct: number | null;
  ltv_pct: number | null;
  occupancy_pct: number | null;
  wale_years: number | null;
};

export type CorporateDocumentSignals = {
  management_commentary: string[];
  segment_performance: string[];
  capex_plans: string[];
  management_guidance: string[];
  order_book: string[];
  capacity_expansion: string[];
  pricing_power: string[];
  raw_material_exposure: string[];
  related_party_transactions: string[];
  auditor_observations: string[];
  contingent_liabilities: string[];
  future_opportunities: string[];
};

export type AnalyzedFinancialDocument = {
  document_id: string;
  document_type: FinancialDocumentType;
  title: string;
  agency_or_source: string;
  url: string;
  publication_date: string | null;
  content_type: string | null;
  http_status: number | null;
  fetched_bytes: number;
  page_count: number | null;
  pages_extracted: number;
  extraction_method: "html_text" | "pdf_text" | "metadata_only" | "unavailable";
  status: "analyzed" | "metadata_only" | "unavailable";
  credit_rating: string | null;
  rating_outlook: string | null;
  liquidity_summary: string | null;
  key_drivers: string[];
  key_risks: string[];
  corporate_signals?: CorporateDocumentSignals;
  evidence_references: DocumentEvidenceReference[];
  extracted_metrics: ExtractedDocumentMetrics;
  retrieved_at: string;
};

export type DocumentAnalysisBundle = {
  documents_analyzed: number;
  pdf_documents_analyzed: number;
  html_documents_analyzed: number;
  metadata_only_count: number;
  elapsed_ms?: number;
  primary_credit_rating: string | null;
  primary_rating_agency: string | null;
  consolidated_metrics: ExtractedDocumentMetrics;
  consolidated_corporate_signals?: CorporateDocumentSignals;
  key_drivers: string[];
  key_risks: string[];
  liquidity_summary: string | null;
  evidence_references: DocumentEvidenceReference[];
  documents: AnalyzedFinancialDocument[];
};

const ALLOWED_DOCUMENT_HOSTS = new Set([
  "crisil.com",
  "www.crisil.com",
  "icra.in",
  "www.icra.in",
  "careratings.com",
  "www.careratings.com",
  "bseindia.com",
  "www.bseindia.com",
  "nseindia.com",
  "www.nseindia.com",
  "nsearchives.nseindia.com",
  "archives.nseindia.com",
  "sec.gov",
  "www.sec.gov",
  "data.sec.gov",
]);

const DOC_CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_DOC_CACHE = 80;
const MAX_HTML_BYTES = 1_200_000;
const HTML_TIMEOUT_MS = 4_500;
const PDF_TIMEOUT_MS = 5_000;
const USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const docCache = new Map<string, { expiresAt: number; data: AnalyzedFinancialDocument }>();

export function isAllowedFinancialDocumentUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_DOCUMENT_HOSTS.has(host);
  } catch {
    return false;
  }
}

export function computeDocumentId(url: string): string {
  return `doc_${createHash("sha256").update(url).digest("hex").slice(0, 12)}`;
}

export function classifyDocumentType(url: string, label: string): FinancialDocumentType {
  const s = `${url} ${label}`.toLowerCase();
  if (s.includes("crisil")) return "crisil_rating";
  if (s.includes("icra")) return "icra_rating";
  if (s.includes("careratings") || s.includes("from care")) return "care_rating";
  if (s.includes("sec.gov")) return "sec_filing";
  if (/annual\s*report|ar\s*fy\d{2,4}|integrated\s*report/i.test(s)) return "annual_report";
  if (/transcript|concall|earnings\s*call|conference\s*call/i.test(s)) return "earnings_transcript";
  if (/presentation|investor\s*deck|ppt\b|investor\s*update/i.test(s)) return "investor_presentation";
  if (/quarter|q[1-4]\s*fy|financial\s*result|unaudited|audited\s*result|reg\s*33/i.test(s)) {
    return "quarterly_result";
  }
  return "corporate_disclosure";
}

export function extractPublicationDate(url: string, label: string, bodySnippet?: string): string | null {
  const sources = [label, url, (bodySnippet ?? "").slice(0, 800)];
  for (const src of sources) {
    // ISO date YYYY-MM-DD
    const iso = src.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
    if (iso?.[1]) return iso[1];
    // CARE filename pattern YYYYMMDD
    const compact = src.match(/\b(20[12]\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])\d{0,4}_/);
    if (compact) return `${compact[1]}-${compact[2]}-${compact[3]}`;
    // DD Mon YYYY or Mon YYYY
    const dmy = src.match(
      /\b(\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+20\d{2})\b/i,
    );
    if (dmy?.[1]) return dmy[1];
    const my = src.match(/\b((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+20\d{2})\b/i);
    if (my?.[1]) return my[1];
    const dm = src.match(/\b(\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec))\b/i);
    if (dm?.[1]) return dm[1];
  }
  return null;
}

function emptyExtractedMetrics(): ExtractedDocumentMetrics {
  return {
    credit_rating: null,
    rating_outlook: null,
    gnpa_pct: null,
    nnpa_pct: null,
    car_pct: null,
    tier1_pct: null,
    nim_pct: null,
    casa_pct: null,
    pcr_pct: null,
    ltv_pct: null,
    occupancy_pct: null,
    wale_years: null,
  };
}

export function emptyCorporateSignals(): CorporateDocumentSignals {
  return {
    management_commentary: [],
    segment_performance: [],
    capex_plans: [],
    management_guidance: [],
    order_book: [],
    capacity_expansion: [],
    pricing_power: [],
    raw_material_exposure: [],
    related_party_transactions: [],
    auditor_observations: [],
    contingent_liabilities: [],
    future_opportunities: [],
  };
}

function countCorporateSignals(signals: CorporateDocumentSignals): number {
  return (
    signals.management_commentary.length +
    signals.segment_performance.length +
    signals.capex_plans.length +
    signals.management_guidance.length +
    signals.order_book.length +
    signals.capacity_expansion.length +
    signals.pricing_power.length +
    signals.raw_material_exposure.length +
    signals.related_party_transactions.length +
    signals.auditor_observations.length +
    signals.contingent_liabilities.length +
    signals.future_opportunities.length
  );
}

function cleanHtmlToPlainText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;|&rsquo;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function detectAgency(url: string, label: string): string {
  const s = `${url} ${label}`.toLowerCase();
  if (s.includes("crisil")) return "CRISIL";
  if (s.includes("icra")) return "ICRA";
  if (s.includes("care")) return "CARE Ratings";
  if (s.includes("bseindia")) return "BSE India";
  if (s.includes("nseindia")) return "NSE India";
  if (s.includes("sec.gov")) return "SEC EDGAR";
  return "Official Filing";
}

function extractBoundedPct(text: string, patterns: RegExp[], min: number, max: number): number | null {
  for (const re of patterns) {
    const m = text.match(re);
    if (m?.[1]) {
      const val = Number(m[1]);
      if (Number.isFinite(val) && val >= min && val <= max) {
        return Number(val.toFixed(2));
      }
    }
  }
  return null;
}

async function readStreamBounded(
  response: Response,
  maxBytes: number,
): Promise<Uint8Array> {
  if (!response.body) {
    const ab = await response.arrayBuffer();
    return new Uint8Array(ab.slice(0, maxBytes));
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      const remaining = maxBytes - total;
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        total += remaining;
        await reader.cancel().catch(() => undefined);
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return merged;
}

/**
 * Pure structured extractor over plain text of a CRISIL/ICRA/CARE/Exchange document.
 * Exported for deterministic unit testing.
 */
export function extractStructuredDocumentFindings(options: {
  text: string;
  companyName?: string | null;
  agency: string;
}): {
  credit_rating: string | null;
  rating_outlook: string | null;
  liquidity_summary: string | null;
  key_drivers: string[];
  key_risks: string[];
  corporate_signals: CorporateDocumentSignals;
  metrics: ExtractedDocumentMetrics;
} {
  const { text, agency } = options;
  const metrics = emptyExtractedMetrics();
  const corporateSignals = emptyCorporateSignals();

  // Credit rating grade extraction (strict boundary prevents prose false positives like "ICRA An Affiliate")
  const ratingMatch = text.match(
    /(?:(?:\b(?:CRISIL|Crisil|ICRA|CARE)\s+|\[ICRA\]\s*)(?:AAA|AA\+|AA-|AA|A1\+|A1|A\+|A-|A|BBB\+|BBB-|BBB)(?:\/(?:Stable|Positive|Negative|Watch))?)(?![A-Za-z0-9])/,
  );
  let creditRating = ratingMatch ? ratingMatch[0]!.replace(/\s+/g, " ").trim() : null;
  if (creditRating) {
    creditRating = creditRating.replace(/^Crisil\b/, "CRISIL");
  }
  const outlookMatch = text.match(
    /(?:Outlook[:\s]+|\/|;\s*)(Stable|Positive|Negative|Rating Watch)\b/i,
  );
  const ratingOutlook = outlookMatch ? outlookMatch[1]! : null;
  metrics.credit_rating = creditRating;
  metrics.rating_outlook = ratingOutlook;

  // Quantitative sector disclosures from official rating rationale / filing prose
  metrics.gnpa_pct = extractBoundedPct(
    text,
    [
      /(?:gross\s+(?:npa|non-performing\s+assets?|stage\s*3)|gnpa)[^.]{0,55}?(?:stood\s+at|at|of|remained\s+at|improved\s+to|was)\s+(\d{1,2}(?:\.\d{1,2})?)\s*%/i,
      /(?:gnpa|gross\s+npa)\s*(?:ratio)?\s*[:=]?\s*(\d{1,2}(?:\.\d{1,2})?)\s*%/i,
    ],
    0.05,
    35,
  );
  metrics.nnpa_pct = extractBoundedPct(
    text,
    [
      /(?:net\s+(?:npa|non-performing\s+assets?|stage\s*3)|nnpa)[^.]{0,55}?(?:stood\s+at|at|of|remained\s+at|improved\s+to|was)\s+(\d{1,2}(?:\.\d{1,2})?)\s*%/i,
      /(?:nnpa|net\s+npa)\s*(?:ratio)?\s*[:=]?\s*(\d{1,2}(?:\.\d{1,2})?)\s*%/i,
    ],
    0.01,
    25,
  );
  metrics.car_pct = extractBoundedPct(
    text,
    [
      /(?:capital\s+adequacy\s+ratio|overall\s+car|crar|total\s+car)[^.]{0,55}?(?:stood\s+at|at|of|was|remained\s+healthy\s+at)\s+(\d{1,2}(?:\.\d{1,2})?)\s*%/i,
      /\b(?:crar|car)\s*[:=]?\s*(\d{1,2}(?:\.\d{1,2})?)\s*%/i,
    ],
    8,
    60,
  );
  metrics.tier1_pct = extractBoundedPct(
    text,
    [
      /(?:tier[- ]?1\s+(?:capital|car|crar|ratio))[^.]{0,55}?(?:stood\s+at|at|of|was)\s+(\d{1,2}(?:\.\d{1,2})?)\s*%/i,
    ],
    6,
    55,
  );
  metrics.nim_pct = extractBoundedPct(
    text,
    [
      /(?:net\s+interest\s+margin|nim)[^.]{0,55}?(?:stood\s+at|at|of|was|remained\s+at)\s+(\d{1,2}(?:\.\d{1,2})?)\s*%/i,
    ],
    1.0,
    20,
  );
  metrics.casa_pct = extractBoundedPct(
    text,
    [
      /(?:casa\s+(?:ratio|deposits|share))[^.]{0,55}?(?:stood\s+at|at|of|was|accounted\s+for)\s+(\d{1,2}(?:\.\d{1,2})?)\s*%/i,
    ],
    10,
    80,
  );
  metrics.pcr_pct = extractBoundedPct(
    text,
    [
      /(?:provision\s+coverage\s+ratio|pcr)[^.]{0,55}?(?:stood\s+at|at|of|was)\s+(\d{2,3}(?:\.\d{1,2})?)\s*%/i,
    ],
    20,
    100,
  );
  metrics.ltv_pct = extractBoundedPct(
    text,
    [
      /(?:net\s+debt\s+to\s+(?:assets\s+under\s+management|aum|enterprise\s+value|gav)|loan[- ]to[- ]value|ltv)[^.]{0,45}?(?:of|at|stood\s+at|remained\s+low\s+at)\s+(\d{1,2}(?:\.\d{1,2})?)\s*%/i,
    ],
    0.5,
    85,
  );
  metrics.occupancy_pct = extractBoundedPct(
    text,
    [
      /(?:committed\s+occupancy|portfolio\s+occupancy|occupancy)[^.]{0,45}?(?:of|at|stood\s+at|remained\s+healthy\s+at)\s+(\d{2,3}(?:\.\d{1,2})?)\s*%/i,
    ],
    30,
    100,
  );
  metrics.wale_years = extractBoundedPct(
    text,
    [
      /(?:weighted\s+average\s+lease\s+expiry|wale)[^.]{0,40}?(?:of|at)\s+(\d{1,2}(?:\.\d{1,2})?)\s*years?/i,
    ],
    1,
    30,
  );

  // Split text into clean sentences for key drivers, risks & liquidity extraction
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(
      (s) =>
        s.length >= 45 &&
        s.length <= 320 &&
        !/cookie|javascript|copyright|menu|login|1\s+crore\s*=\s*10\s+million|note\s+for\s+media|about\s+crisil|for\s+further\s+information|media\s+relations|annexure\s+-|subscribe\s+to\s+our|disclaimer\s*:/i.test(
          s,
        ),
    );

  const keyDrivers: string[] = [];
  const keyRisks: string[] = [];
  let liquiditySummary: string | null = null;

  for (const s of sentences) {
    if (
      keyDrivers.length < 3 &&
      /(?:strong\s+market\s+position|healthy\s+capital|strong\s+capital|reaffirmed|ratings?\s+continue\s+to\s+reflect|superior\s+liquidity|long-term\s+transmission|diversified\s+asset|market\s+leadership|stable\s+cash\s+flow|revenue\s+grew|operating\s+margin|ebitda\s+margin|order\s+book|strong\s+franchise)/i.test(
        s,
      )
    ) {
      keyDrivers.push(`[${agency}] ${s}`);
    }
    if (
      keyRisks.length < 3 &&
      /(?:weakness|partially\s+offset|susceptible|sensitivity|downward\s+factors?|moderate\s+asset\s+quality|intense\s+competition|concentration\s+risk|tariff\s+step-down|refinancing\s+risk|slowdown\s+in|monitorable|headwinds|margin\s+pressure)/i.test(
        s,
      )
    ) {
      keyRisks.push(`[${agency}] ${s}`);
    }
    if (
      !liquiditySummary &&
      /(?:liquidity[:\s]+(?:superior|strong|adequate)|cash\s+and\s+bank\s+balances|liquidity\s+coverage\s+ratio|lcr\s+of|unencumbered\s+cash)/i.test(
        s,
      )
    ) {
      liquiditySummary = `[${agency}] ${s}`;
    }
    if (
      corporateSignals.management_commentary.length < 2 &&
      /(?:ceo|cfo|managing\s+director|management|we\s+(?:delivered|achieved|continue|expect|remain|saw)|chairperson|commentary)/i.test(
        s,
      )
    ) {
      corporateSignals.management_commentary.push(`[${agency}] ${s}`);
    }
    if (
      corporateSignals.segment_performance.length < 2 &&
      /(?:segment|vertical|bfsi|retail|manufacturing|north\s+america|europe|india\s+business|geography|business\s+unit|division)/i.test(
        s,
      )
    ) {
      corporateSignals.segment_performance.push(`[${agency}] ${s}`);
    }
    if (
      corporateSignals.capex_plans.length < 2 &&
      /(?:capex|capital\s+expenditure|capital\s+outlay|investment\s+plan|greenfield|brownfield)/i.test(s)
    ) {
      corporateSignals.capex_plans.push(`[${agency}] ${s}`);
    }
    if (
      corporateSignals.management_guidance.length < 2 &&
      /(?:guidance|outlook|target\s+margin|aspiration|fy2[5-9]|fy30|pipeline\s+remains|expects?\s+growth)/i.test(s)
    ) {
      corporateSignals.management_guidance.push(`[${agency}] ${s}`);
    }
    if (
      corporateSignals.order_book.length < 2 &&
      /(?:order\s+book|total\s+contract\s+value|\btcv\b|deal\s+wins?|backlog|order\s+inflow)/i.test(s)
    ) {
      corporateSignals.order_book.push(`[${agency}] ${s}`);
    }
    if (
      corporateSignals.capacity_expansion.length < 2 &&
      /(?:capacity\s+expansion|installed\s+capacity|commissioning|new\s+plant|mw\b|gw\b|utilization|store\s+addition)/i.test(
        s,
      )
    ) {
      corporateSignals.capacity_expansion.push(`[${agency}] ${s}`);
    }
    if (
      corporateSignals.pricing_power.length < 2 &&
      /(?:pricing\s+power|price\s+hike|realization|realisation|billing\s+rate|pass[- ]through|gross\s+margin\s+expansion)/i.test(
        s,
      )
    ) {
      corporateSignals.pricing_power.push(`[${agency}] ${s}`);
    }
    if (
      corporateSignals.raw_material_exposure.length < 2 &&
      /(?:raw\s+material|input\s+cost|crude\s+oil|commodity\s+price|pet\s+resin|titanium\s+dioxide|supply\s+chain)/i.test(
        s,
      )
    ) {
      corporateSignals.raw_material_exposure.push(`[${agency}] ${s}`);
    }
    if (
      corporateSignals.related_party_transactions.length < 2 &&
      /(?:related\s+party|arm'?s\s+length|associate\s+company|promoter\s+group\s+entity)/i.test(s)
    ) {
      corporateSignals.related_party_transactions.push(`[${agency}] ${s}`);
    }
    if (
      corporateSignals.auditor_observations.length < 2 &&
      /(?:statutory\s+auditor|independent\s+auditor|unmodified\s+opinion|emphasis\s+of\s+matter|key\s+audit\s+matter|internal\s+financial\s+controls)/i.test(
        s,
      )
    ) {
      corporateSignals.auditor_observations.push(`[${agency}] ${s}`);
    }
    if (
      corporateSignals.contingent_liabilities.length < 2 &&
      /(?:contingent\s+liabilit|tax\s+demand|disputed\s+dues|legal\s+proceedings|arbitration|litigation)/i.test(s)
    ) {
      corporateSignals.contingent_liabilities.push(`[${agency}] ${s}`);
    }
    if (
      corporateSignals.future_opportunities.length < 2 &&
      /(?:ai\s+|generative\s+ai|cloud\s+migration|digital\s+transformation|new\s+product|international\s+expansion|market\s+share\s+gain|tailwind)/i.test(
        s,
      )
    ) {
      corporateSignals.future_opportunities.push(`[${agency}] ${s}`);
    }
  }

  return {
    credit_rating: creditRating,
    rating_outlook: ratingOutlook,
    liquidity_summary: liquiditySummary,
    key_drivers: keyDrivers,
    key_risks: keyRisks,
    corporate_signals: corporateSignals,
    metrics,
  };
}

function buildPageReferences(options: {
  documentId: string;
  sourceUrl: string;
  publicationDate: string | null;
  pages: Array<{ page_number: number | null; text: string }>;
  findings: ReturnType<typeof extractStructuredDocumentFindings>;
}): DocumentEvidenceReference[] {
  const { documentId, sourceUrl, publicationDate, pages, findings } = options;
  const refs: DocumentEvidenceReference[] = [];
  const cs = findings.corporate_signals;
  const targets: Array<{ hint: string; snippet: string }> = [
    ...findings.key_drivers.map((s) => ({ hint: "key_driver", snippet: s })),
    ...findings.key_risks.map((s) => ({ hint: "key_risk", snippet: s })),
    ...(findings.liquidity_summary
      ? [{ hint: "liquidity", snippet: findings.liquidity_summary }]
      : []),
    ...cs.order_book.map((s) => ({ hint: "order_book", snippet: s })),
    ...cs.management_guidance.map((s) => ({ hint: "management_guidance", snippet: s })),
    ...cs.capex_plans.map((s) => ({ hint: "capex_plans", snippet: s })),
    ...cs.segment_performance.map((s) => ({ hint: "segment_performance", snippet: s })),
    ...cs.auditor_observations.map((s) => ({ hint: "auditor_observations", snippet: s })),
    ...cs.contingent_liabilities.map((s) => ({ hint: "contingent_liabilities", snippet: s })),
    ...cs.management_commentary.map((s) => ({ hint: "management_commentary", snippet: s })),
    ...cs.future_opportunities.map((s) => ({ hint: "future_opportunities", snippet: s })),
  ];

  for (const t of targets.slice(0, 8)) {
    const needle = t.snippet.replace(/^\[[^\]]+\]\s*/, "").slice(0, 48).toLowerCase();
    let matchedPage: number | null = pages.length === 1 ? pages[0]!.page_number : null;
    for (const p of pages) {
      if (needle.length >= 12 && p.text.toLowerCase().includes(needle)) {
        matchedPage = p.page_number;
        break;
      }
    }
    refs.push({
      document_id: documentId,
      page_number: matchedPage,
      section_hint: t.hint,
      snippet: t.snippet,
      source_url: sourceUrl,
      publication_date: publicationDate,
    });
  }
  return refs;
}

function isIcraAspNetViewerShell(url: string, html: string): boolean {
  if (!url.toLowerCase().includes("icra.in/rationale/showrationalereport")) return false;
  return (
    html.includes("__VIEWSTATE") &&
    !/key\s+rating\s+drivers|credit\s+strengths|rating\s+action/i.test(cleanHtmlToPlainText(html))
  );
}

function extractEmbeddedIcraPdfUrl(html: string): string | null {
  const m =
    html.match(/https:\/\/(?:www\.)?icra\.in\/Rationale\/GetRationaleReport\?[^"'\s<>]+/i) ??
    html.match(/(\/Rationale\/GetRationaleReport\?[^"'\s<>]+)/i) ??
    html.match(/https:\/\/(?:www\.)?icra\.in\/[^"'\s<>]+\.pdf(?:\?[^"'\s<>]*)?/i);
  if (!m?.[0]) return null;
  const raw = m[1] ? `https://www.icra.in${m[1]}` : m[0];
  return raw.replace(/&amp;/g, "&");
}

function buildMetadataOrUnavailableDoc(options: {
  documentId: string;
  documentType: FinancialDocumentType;
  label: string;
  agency: string;
  url: string;
  publicationDate: string | null;
  contentType: string | null;
  httpStatus: number | null;
  fetchedBytes: number;
  status: "metadata_only" | "unavailable";
  retrievedAt: string;
}): AnalyzedFinancialDocument {
  return {
    document_id: options.documentId,
    document_type: options.documentType,
    title: options.label,
    agency_or_source: options.agency,
    url: options.url,
    publication_date: options.publicationDate,
    content_type: options.contentType,
    http_status: options.httpStatus,
    fetched_bytes: options.fetchedBytes,
    page_count: null,
    pages_extracted: 0,
    extraction_method: options.status,
    status: options.status,
    credit_rating: null,
    rating_outlook: null,
    liquidity_summary: null,
    key_drivers: [],
    key_risks: [],
    evidence_references: [],
    extracted_metrics: emptyExtractedMetrics(),
    retrieved_at: options.retrievedAt,
  };
}

function hasSubstantiveExtractedEvidence(
  findings: ReturnType<typeof extractStructuredDocumentFindings>,
): boolean {
  const m = findings.metrics;
  const hasMetric = Boolean(
    m.credit_rating ||
      m.gnpa_pct !== null ||
      m.nnpa_pct !== null ||
      m.car_pct !== null ||
      m.tier1_pct !== null ||
      m.nim_pct !== null ||
      m.casa_pct !== null ||
      m.pcr_pct !== null ||
      m.ltv_pct !== null ||
      m.occupancy_pct !== null ||
      m.wale_years !== null,
  );
  return (
    hasMetric ||
    findings.key_drivers.length > 0 ||
    findings.key_risks.length > 0 ||
    Boolean(findings.liquidity_summary) ||
    countCorporateSignals(findings.corporate_signals) >= 1
  );
}

async function fetchAndAnalyzePdfUrl(options: {
  documentId: string;
  documentType: FinancialDocumentType;
  url: string;
  label: string;
  agency: string;
  companyName?: string | null;
  retrievedAt: string;
}): Promise<AnalyzedFinancialDocument> {
  const { documentId, documentType, url, label, agency, companyName, retrievedAt } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PDF_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/pdf,application/octet-stream;q=0.9,*/*;q=0.5",
        Referer: url.includes("bseindia.com") ? "https://www.bseindia.com/" : undefined,
      } as Record<string, string>,
      redirect: "follow",
      cache: "no-store",
      signal: controller.signal,
    });
    const contentType = res.headers.get("content-type");
    if (res.status !== 200) {
      return buildMetadataOrUnavailableDoc({
        documentId,
        documentType,
        label,
        agency,
        url,
        publicationDate: extractPublicationDate(url, label),
        contentType,
        httpStatus: res.status,
        fetchedBytes: 0,
        status: "metadata_only",
        retrievedAt,
      });
    }

    const bytes = await readStreamBounded(res, DEFAULT_MAX_PDF_BYTES);
    const pdf = extractPdfTextBounded(bytes, {
      maxBytes: DEFAULT_MAX_PDF_BYTES,
      maxPages: DEFAULT_MAX_PDF_PAGES,
      maxParseMs: DEFAULT_MAX_PDF_PARSE_MS,
    });

    const pubDate = extractPublicationDate(url, label, pdf.full_text);
    if (!pdf.ok || !pdf.full_text) {
      return {
        ...buildMetadataOrUnavailableDoc({
          documentId,
          documentType,
          label,
          agency,
          url,
          publicationDate: pubDate,
          contentType: contentType ?? "application/pdf",
          httpStatus: res.status,
          fetchedBytes: bytes.byteLength,
          status: "metadata_only",
          retrievedAt,
        }),
        page_count: pdf.is_valid_pdf ? pdf.page_count_estimated : null,
      };
    }

    const findings = extractStructuredDocumentFindings({
      text: pdf.full_text,
      companyName,
      agency,
    });
    const substantive = hasSubstantiveExtractedEvidence(findings);
    const refs = buildPageReferences({
      documentId,
      sourceUrl: url,
      publicationDate: pubDate,
      pages: pdf.pages,
      findings,
    });

    return {
      document_id: documentId,
      document_type: documentType,
      title: label,
      agency_or_source: agency,
      url,
      publication_date: pubDate,
      content_type: contentType ?? "application/pdf",
      http_status: res.status,
      fetched_bytes: bytes.byteLength,
      page_count: pdf.page_count_estimated,
      pages_extracted: pdf.pages_extracted,
      extraction_method: substantive ? "pdf_text" : "metadata_only",
      status: substantive ? "analyzed" : "metadata_only",
      credit_rating: findings.credit_rating,
      rating_outlook: findings.rating_outlook,
      liquidity_summary: findings.liquidity_summary,
      key_drivers: findings.key_drivers,
      key_risks: findings.key_risks,
      corporate_signals: findings.corporate_signals,
      evidence_references: refs,
      extracted_metrics: findings.metrics,
      retrieved_at: retrievedAt,
    };
  } catch {
    return buildMetadataOrUnavailableDoc({
      documentId,
      documentType,
      label,
      agency,
      url,
      publicationDate: extractPublicationDate(url, label),
      contentType: "application/pdf",
      httpStatus: null,
      fetchedBytes: 0,
      status: "metadata_only",
      retrievedAt,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchAndAnalyzeSingleDocument(options: {
  url: string;
  label: string;
  companyName?: string | null;
  allowPdfExtraction?: boolean;
}): Promise<AnalyzedFinancialDocument> {
  const { url, label, companyName, allowPdfExtraction = false } = options;
  const cleanUrl = url.split("#")[0] ?? url;
  const documentId = computeDocumentId(cleanUrl);
  const documentType = classifyDocumentType(cleanUrl, label);
  const agency = detectAgency(cleanUrl, label);
  const retrievedAt = new Date().toISOString();

  if (!isAllowedFinancialDocumentUrl(cleanUrl)) {
    return buildMetadataOrUnavailableDoc({
      documentId,
      documentType,
      label,
      agency,
      url: cleanUrl,
      publicationDate: extractPublicationDate(cleanUrl, label),
      contentType: null,
      httpStatus: null,
      fetchedBytes: 0,
      status: "unavailable",
      retrievedAt,
    });
  }

  const now = Date.now();
  const cached = docCache.get(cleanUrl);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  const isPdfUrl = /\.pdf(\?|$)/i.test(cleanUrl) || /AnnPdfOpen\.aspx/i.test(cleanUrl);
  if (isPdfUrl) {
    if (!allowPdfExtraction) {
      return buildMetadataOrUnavailableDoc({
        documentId,
        documentType,
        label,
        agency,
        url: cleanUrl,
        publicationDate: extractPublicationDate(cleanUrl, label),
        contentType: "application/pdf",
        httpStatus: null,
        fetchedBytes: 0,
        status: "metadata_only",
        retrievedAt,
      });
    }
    const pdfDoc = await fetchAndAnalyzePdfUrl({
      documentId,
      documentType,
      url: cleanUrl,
      label,
      agency,
      companyName,
      retrievedAt,
    });
    if (docCache.size >= MAX_DOC_CACHE) {
      const oldestKey = docCache.keys().next().value;
      if (oldestKey) docCache.delete(oldestKey);
    }
    docCache.set(cleanUrl, { expiresAt: Date.now() + DOC_CACHE_TTL_MS, data: pdfDoc });
    return pdfDoc;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HTML_TIMEOUT_MS);
  try {
    const res = await fetch(cleanUrl, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,application/pdf;q=0.8",
      },
      redirect: "follow",
      cache: "no-store",
      signal: controller.signal,
    });
    const contentType = res.headers.get("content-type");

    // Some rating endpoints return application/pdf directly despite non-.pdf URL
    if (res.status === 200 && contentType && /application\/pdf/i.test(contentType)) {
      const bytes = await readStreamBounded(res, DEFAULT_MAX_PDF_BYTES);
      const pdf = extractPdfTextBounded(bytes);
      const pubDate = extractPublicationDate(cleanUrl, label, pdf.full_text);
      const findings = pdf.ok
        ? extractStructuredDocumentFindings({ text: pdf.full_text, companyName, agency })
        : null;
      const substantive = findings ? hasSubstantiveExtractedEvidence(findings) : false;
      const doc: AnalyzedFinancialDocument =
        findings && substantive
          ? {
              document_id: documentId,
              document_type: documentType,
              title: label,
              agency_or_source: agency,
              url: cleanUrl,
              publication_date: pubDate,
              content_type: contentType,
              http_status: res.status,
              fetched_bytes: bytes.byteLength,
              page_count: pdf.page_count_estimated,
              pages_extracted: pdf.pages_extracted,
              extraction_method: "pdf_text",
              status: "analyzed",
              credit_rating: findings.credit_rating,
              rating_outlook: findings.rating_outlook,
              liquidity_summary: findings.liquidity_summary,
              key_drivers: findings.key_drivers,
              key_risks: findings.key_risks,
              corporate_signals: findings.corporate_signals,
              evidence_references: buildPageReferences({
                documentId,
                sourceUrl: cleanUrl,
                publicationDate: pubDate,
                pages: pdf.pages,
                findings,
              }),
              extracted_metrics: findings.metrics,
              retrieved_at: retrievedAt,
            }
          : buildMetadataOrUnavailableDoc({
              documentId,
              documentType,
              label,
              agency,
              url: cleanUrl,
              publicationDate: pubDate,
              contentType,
              httpStatus: res.status,
              fetchedBytes: bytes.byteLength,
              status: "metadata_only",
              retrievedAt,
            });
      docCache.set(cleanUrl, { expiresAt: Date.now() + DOC_CACHE_TTL_MS, data: doc });
      return doc;
    }

    if (res.status !== 200 || !contentType || !/(text|html|xml)/i.test(contentType)) {
      return buildMetadataOrUnavailableDoc({
        documentId,
        documentType,
        label,
        agency,
        url: cleanUrl,
        publicationDate: extractPublicationDate(cleanUrl, label),
        contentType,
        httpStatus: res.status,
        fetchedBytes: 0,
        status: "metadata_only",
        retrievedAt,
      });
    }

    const rawText = (await res.text()).slice(0, MAX_HTML_BYTES);

    // Handle ICRA ASP.NET viewer wrapper honestly: attempt embedded PDF URL, else classify metadata_only
    if (isIcraAspNetViewerShell(cleanUrl, rawText)) {
      const embeddedPdfUrl = extractEmbeddedIcraPdfUrl(rawText);
      if (embeddedPdfUrl && isAllowedFinancialDocumentUrl(embeddedPdfUrl)) {
        const pdfDoc = await fetchAndAnalyzePdfUrl({
          documentId,
          documentType,
          url: embeddedPdfUrl,
          label,
          agency,
          companyName,
          retrievedAt,
        });
        docCache.set(cleanUrl, { expiresAt: Date.now() + DOC_CACHE_TTL_MS, data: pdfDoc });
        return pdfDoc;
      }
      const shellMeta = buildMetadataOrUnavailableDoc({
        documentId,
        documentType,
        label,
        agency,
        url: cleanUrl,
        publicationDate: extractPublicationDate(cleanUrl, label),
        contentType,
        httpStatus: res.status,
        fetchedBytes: rawText.length,
        status: "metadata_only",
        retrievedAt,
      });
      docCache.set(cleanUrl, { expiresAt: Date.now() + DOC_CACHE_TTL_MS, data: shellMeta });
      return shellMeta;
    }

    const plain = cleanHtmlToPlainText(rawText);
    const pubDate = extractPublicationDate(cleanUrl, label, plain);
    const findings = extractStructuredDocumentFindings({
      text: plain,
      companyName,
      agency,
    });
    const substantive = hasSubstantiveExtractedEvidence(findings);
    const refs = substantive
      ? buildPageReferences({
          documentId,
          sourceUrl: cleanUrl,
          publicationDate: pubDate,
          pages: [{ page_number: 1, text: plain }],
          findings,
        })
      : [];

    const analyzed: AnalyzedFinancialDocument = {
      document_id: documentId,
      document_type: documentType,
      title: label,
      agency_or_source: agency,
      url: cleanUrl,
      publication_date: pubDate,
      content_type: contentType,
      http_status: res.status,
      fetched_bytes: rawText.length,
      page_count: 1,
      pages_extracted: substantive ? 1 : 0,
      extraction_method: substantive ? "html_text" : "metadata_only",
      status: substantive ? "analyzed" : "metadata_only",
      credit_rating: findings.credit_rating,
      rating_outlook: findings.rating_outlook,
      liquidity_summary: findings.liquidity_summary,
      key_drivers: findings.key_drivers,
      key_risks: findings.key_risks,
      corporate_signals: findings.corporate_signals,
      evidence_references: refs,
      extracted_metrics: findings.metrics,
      retrieved_at: retrievedAt,
    };

    if (docCache.size >= MAX_DOC_CACHE) {
      const oldestKey = docCache.keys().next().value;
      if (oldestKey) docCache.delete(oldestKey);
    }
    docCache.set(cleanUrl, { expiresAt: Date.now() + DOC_CACHE_TTL_MS, data: analyzed });
    return analyzed;
  } catch {
    return buildMetadataOrUnavailableDoc({
      documentId,
      documentType,
      label,
      agency,
      url: cleanUrl,
      publicationDate: extractPublicationDate(cleanUrl, label),
      contentType: null,
      httpStatus: null,
      fetchedBytes: 0,
      status: "unavailable",
      retrievedAt,
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Selects up to 2 highest-signal HTML rating rationales AND up to 2 highest-signal PDF filings
 * (CARE/ICRA rating PDFs, quarterly results, investor presentations, transcripts, annual reports)
 * and extracts bounded structured evidence in parallel, plus attaches verified filing references.
 */
export async function retrieveAndAnalyzePrimaryDocuments(options: {
  companyName: string;
  symbol: string;
  candidateUrls: Array<{ label: string; url: string; priority?: number }>;
}): Promise<DocumentAnalysisBundle> {
  const tStart = Date.now();
  const { companyName, symbol, candidateUrls } = options;
  const companyTokens = companyName
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !["ltd", "limited", "india", "trust"].includes(t));

  const seen = new Set<string>();
  const ranked = candidateUrls
    .filter((c) => c.url && isAllowedFinancialDocumentUrl(c.url.split("#")[0] ?? c.url))
    .filter((c) => {
      const clean = c.url.split("#")[0] ?? c.url;
      if (seen.has(clean)) return false;
      seen.add(clean);
      return true;
    })
    .map((c) => {
      const lowerUrl = c.url.toLowerCase();
      const docType = classifyDocumentType(c.url, c.label);
      let score = c.priority ?? 0;
      const isHtmlRationale =
        (lowerUrl.includes("crisil.com") && lowerUrl.includes(".html")) ||
        lowerUrl.includes("icra.in/rationale");
      const isPdfTarget =
        /\.pdf(\?|$)/i.test(lowerUrl) || /annpdfopen\.aspx/i.test(lowerUrl);

      if (isHtmlRationale) score += 30;
      if (docType === "care_rating" || docType === "icra_rating") score += 26;
      if (docType === "quarterly_result" || docType === "investor_presentation") score += 22;
      if (docType === "earnings_transcript" || docType === "annual_report") score += 18;

      // Strongly prefer issuer-specific rationales over securitization trust SPVs
      if (
        companyTokens.some((tok) => lowerUrl.includes(tok)) ||
        lowerUrl.includes(symbol.toLowerCase())
      ) {
        score += 40;
      }
      if (/trust|series|securit|pool|pharaoh/i.test(lowerUrl) && !/invit|reit|trust/i.test(companyName)) {
        score -= 35;
      }
      return { ...c, score, isHtmlRationale, isPdfTarget };
    })
    .sort((a, b) => b.score - a.score);

  const htmlTargets = ranked.filter((r) => r.isHtmlRationale).slice(0, 2);

  // Select up to 4 type-diverse PDFs so Rating PDFs (A09/A10), Annual/Quarterly Reports (A11),
  // Investor Presentations (A12), and Earnings Call Transcripts (A13) are all covered cleanly.
  const pdfPool = ranked.filter((r) => !r.isHtmlRationale && r.isPdfTarget);
  const pdfTargets: typeof pdfPool = [];
  const pickOneByTypes = (types: FinancialDocumentType[]) => {
    const match = pdfPool.find(
      (r) =>
        types.includes(classifyDocumentType(r.url, r.label)) &&
        !pdfTargets.some((p) => p.url === r.url),
    );
    if (match) pdfTargets.push(match);
  };
  pickOneByTypes(["care_rating", "icra_rating"]);
  pickOneByTypes(["earnings_transcript"]);
  pickOneByTypes(["investor_presentation"]);
  pickOneByTypes(["annual_report", "quarterly_result"]);
  for (const r of pdfPool) {
    if (pdfTargets.length >= 4) break;
    if (!pdfTargets.some((p) => p.url === r.url)) pdfTargets.push(r);
  }

  const metaTargets = ranked
    .filter(
      (r) =>
        !htmlTargets.some((h) => h.url === r.url) &&
        !pdfTargets.some((p) => p.url === r.url),
    )
    .slice(0, 2);

  const [analyzedHtml, analyzedPdf, metaDocs] = await Promise.all([
    Promise.all(
      htmlTargets.map((t) =>
        fetchAndAnalyzeSingleDocument({ url: t.url, label: t.label, companyName }),
      ),
    ),
    Promise.all(
      pdfTargets.map((t) =>
        fetchAndAnalyzeSingleDocument({
          url: t.url,
          label: t.label,
          companyName,
          allowPdfExtraction: true,
        }),
      ),
    ),
    Promise.all(
      metaTargets.map((t) =>
        fetchAndAnalyzeSingleDocument({
          url: t.url,
          label: t.label,
          companyName,
          allowPdfExtraction: false,
        }),
      ),
    ),
  ]);

  const allDocs = [...analyzedHtml, ...analyzedPdf, ...metaDocs];
  const consolidated = emptyExtractedMetrics();
  const consolidatedSignals = emptyCorporateSignals();
  let primaryCreditRating: string | null = null;
  let primaryRatingAgency: string | null = null;
  let liquiditySummary: string | null = null;
  const keyDrivers: string[] = [];
  const keyRisks: string[] = [];
  const evidenceRefs: DocumentEvidenceReference[] = [];

  for (const d of allDocs) {
    if (d.status !== "analyzed") continue;
    if (!primaryCreditRating && d.credit_rating) {
      primaryCreditRating =
        d.rating_outlook && !d.credit_rating.includes("/")
          ? `${d.credit_rating} (${d.rating_outlook})`
          : d.credit_rating;
      primaryRatingAgency = d.agency_or_source;
    }
    if (!liquiditySummary && d.liquidity_summary) {
      liquiditySummary = d.liquidity_summary;
    }
    for (const drv of d.key_drivers) {
      if (keyDrivers.length < 6 && !keyDrivers.includes(drv)) keyDrivers.push(drv);
    }
    for (const rsk of d.key_risks) {
      if (keyRisks.length < 6 && !keyRisks.includes(rsk)) keyRisks.push(rsk);
    }
    for (const ref of d.evidence_references) {
      if (evidenceRefs.length < 18) evidenceRefs.push(ref);
    }
    if (d.corporate_signals) {
      const mergeSignal = (key: keyof CorporateDocumentSignals) => {
        for (const item of d.corporate_signals![key]) {
          if (consolidatedSignals[key].length < 4 && !consolidatedSignals[key].includes(item)) {
            consolidatedSignals[key].push(item);
          }
        }
      };
      (Object.keys(consolidatedSignals) as Array<keyof CorporateDocumentSignals>).forEach(mergeSignal);
    }
    const m = d.extracted_metrics;
    consolidated.credit_rating = consolidated.credit_rating ?? m.credit_rating;
    consolidated.rating_outlook = consolidated.rating_outlook ?? m.rating_outlook;
    consolidated.gnpa_pct = consolidated.gnpa_pct ?? m.gnpa_pct;
    consolidated.nnpa_pct = consolidated.nnpa_pct ?? m.nnpa_pct;
    consolidated.car_pct = consolidated.car_pct ?? m.car_pct;
    consolidated.tier1_pct = consolidated.tier1_pct ?? m.tier1_pct;
    consolidated.nim_pct = consolidated.nim_pct ?? m.nim_pct;
    consolidated.casa_pct = consolidated.casa_pct ?? m.casa_pct;
    consolidated.pcr_pct = consolidated.pcr_pct ?? m.pcr_pct;
    consolidated.ltv_pct = consolidated.ltv_pct ?? m.ltv_pct;
    consolidated.occupancy_pct = consolidated.occupancy_pct ?? m.occupancy_pct;
    consolidated.wale_years = consolidated.wale_years ?? m.wale_years;
  }

  const analyzedDocs = allDocs.filter((d) => d.status === "analyzed");
  return {
    documents_analyzed: analyzedDocs.length,
    pdf_documents_analyzed: analyzedDocs.filter((d) => d.extraction_method === "pdf_text").length,
    html_documents_analyzed: analyzedDocs.filter((d) => d.extraction_method === "html_text").length,
    metadata_only_count: allDocs.filter((d) => d.status === "metadata_only").length,
    elapsed_ms: Date.now() - tStart,
    primary_credit_rating: primaryCreditRating,
    primary_rating_agency: primaryRatingAgency,
    consolidated_metrics: consolidated,
    consolidated_corporate_signals: consolidatedSignals,
    key_drivers: keyDrivers,
    key_risks: keyRisks,
    liquidity_summary: liquiditySummary,
    evidence_references: evidenceRefs,
    documents: allDocs,
  };
}
