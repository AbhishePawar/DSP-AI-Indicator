"""Bounded discovery of candidate financial statement pages.

Statement recognition is not financial verification.
Physical PDF page numbers are retained as evidence.
"""

from dataclasses import dataclass
from hashlib import sha256
import re
from time import monotonic

from dsp_platform.research_retrieval.pdf_extraction import (
    PdfExtractionError,
)

from dsp_platform.research_retrieval.selective_pdf_extraction import (
    extract_selected_pages,
    ExtractedPdfPage,
)


PATTERNS = {
    "balance_sheet": (
        r"\bbalance\s+sheet\b",
        r"\bstatement\s+of\s+financial\s+position\b",
        r"\bstatement\s+of\s+assets\s+and\s+liabilities\b",
    ),
    "income_statement": (
        r"\bprofit\s+and\s+loss\s+(?:account|statement)\b",
        r"\bstatement\s+of\s+profit\s+and\s+loss\b",
        r"\bprofit\s*(?:and|&)\s*loss\s+(?:account|statement)\b",
        r"\bstatement\s+of\s+profit\s*(?:and|&)\s*loss\b",
        r"\bincome\s+statement\b",
        r"\bstatement\s+of\s+comprehensive\s+income\b",
        r"\bstatement\s+of\s+operations\b",
    ),
    "cash_flow": (
        r"\bcash\s+flow\s+statement\b",
        r"\bstatement\s+of\s+cash\s+flows?\b",
        r"\bcash\s*flows?\s+statement\b",
        r"\bstatement\s+of\s+cashflows?\b",
    ),
    "fund_portfolio": (
        r"\bportfolio\s+of\s+investments\b",
        r"\bschedule\s+of\s+investments\b",
        r"\bportfolio\s+disclosure\b",
    ),
    "distribution": (
        r"\bnet\s+distributable\s+cash\s+flows?\b",
        r"\bdistribution\s+per\s+unit\b",
    ),
}


ROW_MARKERS = {
    "balance_sheet": (
        "total assets",
        "total liabilities",
        "capital and liabilities",
        "capital & liabilities",
        "equity and liabilities",
        "other liabilities",
        "fixed assets",
        "advances",
        "reserves and surplus",
        "current assets",
        "non-current assets",
        "share capital",
        "borrowings",
        "investments",
        "deposits",
    ),
    "income_statement": (
        "revenue",
        "interest earned",
        "interest expended",
        "total expenditure",
        "provisions and contingencies",
        "interest income",
        "other income",
        "total income",
        "operating expenses",
        "profit before tax",
        "profit after tax",
        "net profit",
        "earnings per share",
        "minority interest",
    ),
    "cash_flow": (
        "operating activities",
        "investing activities",
        "financing activities",
        "cash and cash equivalents",
        "net cash flow",
        "cash generated from operations",
        "cash used in investing",
        "cash used in financing",
    ),
    "fund_portfolio": (
        "isin",
        "market value",
        "net assets",
        "quantity",
        "rating",
    ),
    "distribution": (
        "cash flow",
        "distribution",
        "net debt",
        "interest",
    ),
}


@dataclass(frozen=True, slots=True)
class FinancialPageCandidate:

    page_number: int

    statement_type: str

    accounting_basis: str

    score: int

    document_sha256: str

    text_sha256: str

    matched_markers: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class FinancialPageDiscovery:

    document_sha256: str

    total_pdf_pages: int

    scanned_pages: int

    candidates: tuple[FinancialPageCandidate, ...]

    unavailable_pages: tuple[int, ...]

    scan_complete: bool

    financial_metrics_verified: bool = False

    authorized_for_valuation: bool = False


def normalize(text):

    return " ".join(
        text.casefold().split()
    )


def classify_financial_page(
    page: ExtractedPdfPage,
) -> tuple[FinancialPageCandidate, ...]:

    if not isinstance(page, ExtractedPdfPage):

        raise ValueError("Invalid extracted page")

    if sha256(
        page.text.encode("utf-8")
    ).hexdigest() != page.text_sha256:

        raise ValueError("Page text integrity failure")

    lines = [
        normalize(line)
        for line in page.text.splitlines()
        if line.strip()
    ]

    if not lines:

        return ()

    header = " ".join(lines[:15])

    full = " ".join(lines)

    # Contents pages are navigation evidence,
    # not financial statements.

    if any(
        marker in header
        for marker in (
            "table of contents",
            "what's inside",
            "what’s inside",
            "contents page",
        )
    ):

        return ()

    # Auditor reports and notes may mention statement
    # names without actually containing the statements.

    if any(
        marker in header
        for marker in (
            "independent auditor's report",
            "independent auditor’s report",
            "independent auditors' report",
            "notes to the financial statements",
            "notes to consolidated financial statements",
            "notes to standalone financial statements",
        )
    ):

        return ()

    consolidated = "consolidated" in header

    standalone = (
        "standalone" in header
        or "separate financial" in header
    )

    if consolidated and standalone:

        basis = "ambiguous"

    elif consolidated:

        basis = "consolidated"

    elif standalone:

        basis = "standalone"

    else:

        basis = "unknown"

    # Require numerical table evidence.

    numeric_cells = re.findall(
        r"(?<![\w.])\(?-?\d[\d,]*(?:\.\d+)?\)?(?![\w.])",
        page.text,
    )

    if len(numeric_cells) < 6:

        return ()

    candidates = []

    for statement, patterns in PATTERNS.items():

        if not any(
            re.search(pattern, header)
            for pattern in patterns
        ):

            continue

        matched = tuple(
            marker
            for marker in ROW_MARKERS[statement]
            if marker in full
        )

        if len(matched) < 2:

            continue

        score = (
            10
            + len(matched) * 2
            + min(len(numeric_cells) // 10, 5)
        )

        if basis == "consolidated":

            score += 3

        candidates.append(
            FinancialPageCandidate(
                page_number=page.page_number,
                statement_type=statement,
                accounting_basis=basis,
                score=score,
                document_sha256=page.document_sha256,
                text_sha256=page.text_sha256,
                matched_markers=matched,
            )
        )

    return tuple(candidates)


def discover_financial_pages(
    raw: bytes,
    document_sha256: str,
    *,
    max_scan_pages: int = 800,
    batch_size: int = 40,
    deadline_seconds: int = 240,
) -> FinancialPageDiscovery:

    if (
        type(max_scan_pages) is not int
        or not 1 <= max_scan_pages <= 2000
        or type(batch_size) is not int
        or not 1 <= batch_size <= 40
        or type(deadline_seconds) is not int
        or not 1 <= deadline_seconds <= 600
    ):

        raise ValueError("Invalid discovery limits")

    started = monotonic()

    first = extract_selected_pages(
        raw,
        document_sha256,
        (1,),
        mode="plain",
    )

    count = first.total_pdf_pages

    candidates = []

    unavailable = set()

    scanned = set()

    def accept(result, requested):

        if result.document_sha256 != document_sha256:

            raise PdfExtractionError(
                "Discovery document mismatch"
            )

        if result.total_pdf_pages != count:

            raise PdfExtractionError(
                "Discovery page count changed"
            )

        scanned.update(requested)

        unavailable.update(
            result.unavailable_pages
        )

        for page in result.pages:

            candidates.extend(
                classify_financial_page(page)
            )

    accept(first, (1,))

    # Financial statements are often near the end
    # of annual reports. Scan backwards first.
    # This is a priority heuristic, not a page assumption.

    remaining = list(
        range(count, 1, -1)
    )

    remaining = remaining[
        :max_scan_pages - 1
    ]

    for index in range(
        0,
        len(remaining),
        batch_size,
    ):

        if monotonic() - started >= deadline_seconds:

            break

        batch = tuple(
            remaining[
                index:index + batch_size
            ]
        )

        try:

            result = extract_selected_pages(
                raw,
                document_sha256,
                batch,
                mode="plain",
            )

            accept(result, batch)

        except PdfExtractionError:

            unavailable.update(batch)
            scanned.update(batch)

    candidates.sort(
        key=lambda c: (
            c.statement_type,
            c.accounting_basis != "consolidated",
            -c.score,
            c.page_number,
        )
    )

    return FinancialPageDiscovery(
        document_sha256=document_sha256,
        total_pdf_pages=count,
        scanned_pages=len(scanned),
        candidates=tuple(candidates),
        unavailable_pages=tuple(sorted(unavailable)),
        scan_complete=(
            len(scanned) == count
            and not unavailable
        ),
    )
