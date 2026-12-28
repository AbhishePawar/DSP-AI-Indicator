"""Historical NBFC research from a reviewed Bajaj Finance filing layout.

The first supported profile is FY2026 (comparative FY2025). No external
network, storage writes, valuation authority, or general issuer support.
"""

import hashlib
import re
import unicodedata
from decimal import Decimal, localcontext

from dsp_platform.research_retrieval.pdf_extraction import extract_pdf_text

SOURCE_HASH = "2c28901f844de2daa482bd88f2c31ac41106587f955b6211eac970fbee3a2777"
SOURCE_URL = (
    "https://www.bajajfinserv.in/finance-digital-annual-report-fy26/"
    "bajaj-finance-ltd-ar-2025-26-assets/pdf/consolidated-financial-statements.pdf"
)


class NbfcStatementError(ValueError):
    """Unsupported or inconsistent historical financial evidence."""


def require(condition, message):
    if not condition:
        raise NbfcStatementError(message)


def normalize_bajaj_finance_fy2026(raw: bytes):
    """Extract only the exact reviewed PDF; never trust caller-supplied text."""
    require(isinstance(raw, bytes), "PDF bytes required")
    require(len(raw) <= 20 * 1024 * 1024 and raw.startswith(b"%PDF-"),
            "Invalid PDF input")
    require(hashlib.sha256(raw).hexdigest() == SOURCE_HASH,
            "Unreviewed filing hash")
    text = extract_pdf_text(raw)
    return _parse_reviewed_text(text)


def _parse_reviewed_text(text):
    """Internal layout parser; input must come from reviewed PDF extraction."""
    require(isinstance(text, str) and 0 < len(text) <= 2_000_000,
            "Invalid extracted text")
    source_hash = SOURCE_HASH
    text_hash = hashlib.sha256(text.encode("utf-8")).hexdigest()
    parts = re.split(r"\[PDF page (\d+)\]", text)

    pages = {
        int(parts[i]): parts[i + 1]
        for i in range(1, len(parts), 2)
    }

    require(len(parts) == 229 and set(pages) == set(range(1, 115)),
            "Page inventory mismatch")

    def key(value):
        # Normalize labels only; retain original excerpts and numeric strings.
        normalized = unicodedata.normalize("NFKC", value).casefold()
        return "".join(
            ch for ch in normalized
            if not ch.isspace()
            and unicodedata.category(ch) != "Cf"
            and ch != "\x07"
        )

    for number, heading in (
        (13, "Consolidated Balance Sheet"),
        (14, "Consolidated Balance Sheet (Contd.)"),
        (15, "Consolidated Statement of Profit and Loss"),
        (16, "Consolidated Statement of Profit and Loss (Contd.)"),
        (19, "Consolidated Statement of Cash Flows"),
        (20, "Consolidated Statement of Cash Flows (Contd.)"),
    ):
        page = key(pages[number])

        require(
            key(heading) in page,
            f"Statement heading mismatch on PDF page {number}: {heading!r}"
        )
        require("crore" in page, f"Currency scale unavailable: page {number}")
        # Verify ordered annual columns rather than just two year mentions.
        require(
            re.search(r"2026\s+2025\b", pages[number].replace("\x07", " ")) is not None,
            f"Annual column order unavailable: page {number}"
        )



    amount = (
        r"(?:\([0-9][0-9,]*\.[0-9]{2}\)"
        r"|[0-9][0-9,]*\.[0-9]{2}|-)"
    )

    pattern = re.compile(
        r"\s*(.*?)\s+(" + amount + r")\s+("
        + amount + r")\s*"
    )

    def decimal_value(raw, allow_dash=False):
        raw = raw.replace(",", "")

        if raw == "-":
            require(allow_dash, "Unresolved dash amount")
            return Decimal(0)

        if raw.startswith("("):
            return -Decimal(raw[1:-1])

        return Decimal(raw)

    def find_row(page, label):
        matches = []

        for line in pages[page].splitlines():
            match = pattern.fullmatch(line.replace("\x07", " "))

            if match is None:
                continue

            prefix = re.sub(
                r"\s+\d+\s*$", "", match.group(1)
            )

            if key(prefix) == key(label):
                matches.append((line, match.groups()[1:]))

        return matches

    metrics = {}

    def retain(name, page, line, values, kind="reported"):
        metrics[name] = {
            "status": "candidate",
            "value_kind": kind,
            "currency": "INR",
            "unit": "crore",
            "accounting_basis": "IND_AS",
            "statement_basis": "consolidated",
            "FY2026": str(values[0]),
            "FY2025": str(values[1]),
            "pdf_page": page,
            "source_excerpt": line.strip(),
            "source_hash": source_hash,
            "financial_evidence_verified": False,
            "authorized_for_valuation": False,
        }


    def extract(name, page, label, allow_dash=False):
        rows = find_row(page, label)

        require(
            len(rows) == 1,
            f"Missing or ambiguous row: {name}"
        )

        line, raw = rows[0]

        values = tuple(
            decimal_value(value, allow_dash)
            for value in raw
        )

        retain(name, page, line, values)

    specs = [
        ("cash_and_equivalents", 13, "Cash and cash equivalents"),
        ("other_bank_balances", 13,
         "Bank balances other than cash and cash equivalents"),
        ("loans", 13, "Loans"),
        ("investments", 13, "Investments"),
        ("total_assets", 13, "Total assets"),
        ("debt_securities", 13, "Debt securities"),
        ("other_borrowings", 13,
         "Borrowings (other than debt securities)"),
        ("deposits", 13, "Deposits"),
        ("subordinated_liabilities", 13, "Subordinated liabilities"),

        ("interest_income", 15, "Interest income"),
        ("revenue", 15, "Total revenue from operations"),
        ("other_income", 15, "Other income"),
        ("total_income", 15, "Total income"),
        ("finance_costs", 15, "Finance costs"),
        ("impairment_expense", 15, "Impairment on financial instruments"),
        ("total_expenses", 15, "Total expenses"),
        ("associate_profit", 15, "Share of profit/(loss) from associates"),
        ("profit_before_exceptional_items", 15,
         "Profit before exceptional items and tax"),
        ("profit_before_tax", 15, "Profit before tax"),
        ("tax_expense", 15, "Total tax expense"),
        ("net_income", 15, "Profit after tax"),

        ("operating_cash_flow", 19,
         "Net cash used in operating activities (I)"),
        ("investing_cash_flow", 19,
         "Net cash used in investing activities (II)"),
        ("loan_book_cash_movement", 19,
         "(Increase)/decrease in loans"),
    ]

    for name, page, label in specs:
        extract(name, page, label)

    extract(
        "exceptional_items",
        15,
        "Exceptional items",
        allow_dash=True,
    )


    # The maturity note provides independently presented
    # carrying-value totals for the liability categories.

    note = pages[97]

    require(
        "contractualmaturityprofileofcarryingvalue" in key(note),
        "Unexpected maturity-note layout"
    )

    require(key("As at 31 March 2026 As at 31 March 2025") in key(note),
            "Maturity-note period order mismatch")
    liability_section = re.split(
        r"^\s*LIABILITIES[ \t]*$", note, maxsplit=1, flags=re.MULTILINE
    )

    require(
        len(liability_section) == 2,
        "Liabilities section unavailable"
    )

    six_amounts = re.compile(
        r"\s*" + r"\s+".join(
            "(" + amount + ")" for _ in range(6)
        ) + r"\s*"
    )

    totals = []

    for line in liability_section[1].splitlines():
        match = six_amounts.fullmatch(line.replace("\x07", " "))
        if match:
            totals.append((line, match.groups()))

    require(len(totals) == 1, "Ambiguous maturity-note total")

    line, raw = totals[0]

    values = tuple(decimal_value(x) for x in raw)

    require(
        values[0] + values[1] == values[2],
        "FY2026 liability maturity reconciliation failed"
    )

    require(
        values[3] + values[4] == values[5],
        "FY2025 liability maturity reconciliation failed"
    )

    retain(
        "total_liabilities",
        97,
        line,
        (values[2], values[5]),
    )

    lease_rows = []

    for line in liability_section[1].splitlines():
        if key(line).startswith("leaseliabilities"):
            numbers = re.findall(amount, line.replace("\x07", " "))

            if len(numbers) == 6:
                lease_rows.append((line, numbers))

    require(len(lease_rows) == 1, "Ambiguous lease liabilities")

    line, raw = lease_rows[0]
    values = tuple(decimal_value(x) for x in raw)

    require(
        values[0] + values[1] == values[2],
        "FY2026 lease reconciliation failed"
    )

    require(
        values[3] + values[4] == values[5],
        "FY2025 lease reconciliation failed"
    )

    retain(
        "lease_liabilities",
        97,
        line,
        (values[2], values[5]),
    )

    def value(metric, year):
        return Decimal(metrics[metric][year])

    years = ("FY2026", "FY2025")

    equity = tuple(
        value("total_assets", year)
        - value("total_liabilities", year)
        for year in years
    )

    retain(
        "calculated_total_equity",
        None,
        "Total assets minus total liabilities",
        equity,
        kind="calculated",
    )

    metrics["calculated_total_equity"]["source_metrics"] = [
        "total_assets",
        "total_liabilities",
    ]

    # Use reported equity only if its exact label is present.
    reported = find_row(14, "Total equity")

    if len(reported) == 1:
        line, raw = reported[0]

        retain(
            "reported_total_equity",
            14,
            line,
            tuple(decimal_value(x) for x in raw),
        )

        for year in years:
            require(
                value("reported_total_equity", year)
                == value("calculated_total_equity", year),
                "Balance sheet accounting equation failed"
            )

        balance_status = "pass"

    else:
        balance_status = "reported_equity_review_required"

    require(balance_status == "pass", "Reported equity unavailable")

    # Continuation pages: preserve the actual reported equity and cash flows.
    for name, page, label in (
        ("parent_equity", 14, "Equity attributable to owners of the Company"),
        ("noncontrolling_equity", 14, "Non-controlling interest"),
        ("reported_total_liabilities_and_equity", 14, "Total liabilities and equity"),
        ("financing_cash_flow", 20, "Net cash generated from financing activities (III)"),
        ("net_cash_change", 20, "Net increase/(decrease) in cash and cash equivalents (I+II+III)"),
        ("opening_cash", 20, "Cash and cash equivalents at the beginning of the year"),
        ("closing_cash", 20, "Cash and cash equivalents at the end of the year"),
        ("dividends_paid_cash_outflow", 20, "Dividends paid"),
    ):
        extract(name, page, label)

    # The owners and minority labels recur under OCI and comprehensive income.
    # Restrict selection to the exact profit-after-tax attribution section.
    lines = pages[16].splitlines()
    starts = [i for i, line in enumerate(lines)
              if key(line) == key("Profit after tax attributable to")]
    ends = [i for i, line in enumerate(lines)
            if key(line) == key("Other comprehensive income attributable to")]
    require(len(starts) == len(ends) == 1 and starts[0] < ends[0],
            "Profit attribution section ambiguous")
    original_page = pages[16]
    try:
        pages[16] = "\n".join(lines[starts[0]+1:ends[0]])
        extract("parent_net_income", 16, "Owner's of the Company")
        extract("noncontrolling_net_income", 16, "Non-controlling interest")
    finally:
        pages[16] = original_page

    for name, label in (("basic_eps", "Basic (C)"),
                        ("diluted_eps", "Diluted (C)")):
        extract(name, 16, label)
        metrics[name]["unit"] = "INR_per_share"



    checks = {}

    for year in years:
        equations = {
            "balance_sheet": (
                value("total_assets", year) - value("total_liabilities", year)
                - value("reported_total_equity", year)
            ),
            "reported_balance_total": (
                value("reported_total_liabilities_and_equity", year)
                - value("total_assets", year)
            ),
            "equity_attribution": (
                value("parent_equity", year) + value("noncontrolling_equity", year)
                - value("reported_total_equity", year)
            ),
            "profit_attribution": (
                value("parent_net_income", year) + value("noncontrolling_net_income", year)
                - value("net_income", year)
            ),
            "cash_flow_total": (
                value("operating_cash_flow", year) + value("investing_cash_flow", year)
                + value("financing_cash_flow", year) - value("net_cash_change", year)
            ),
            "cash_flow_bridge": (
                value("opening_cash", year) + value("net_cash_change", year)
                - value("closing_cash", year)
            ),
            "balance_sheet_cash": (
                value("closing_cash", year) - value("cash_and_equivalents", year)
            ),
            "income_reconciliation": (
                value("revenue", year)
                + value("other_income", year)
                - value("total_income", year)
            ),
            "pre_exceptional_profit": (
                value("total_income", year)
                - value("total_expenses", year)
                + value("associate_profit", year)
                - value("profit_before_exceptional_items", year)
            ),
            "profit_before_tax": (
                value("profit_before_exceptional_items", year)
                + value("exceptional_items", year)
                - value("profit_before_tax", year)
            ),
            "net_income": (
                value("profit_before_tax", year)
                - value("tax_expense", year)
                - value("net_income", year)
            ),
        }

        for name, difference in equations.items():
            require(
                abs(difference) <= Decimal("0.02"),
                f"Accounting equation failed: {year} {name}"
            )

            checks[f"{year}:{name}"] = {
                "status": "pass",
                "difference_crore": str(difference),
            }



    for year in years:
        for name in ("total_assets", "reported_total_equity", "loans", "revenue", "net_income", "impairment_expense"):
            require(value(name, year) > 0, f"Invalid ratio input: {year} {name}")
    with localcontext() as ctx:
        ctx.prec = 40

        def growth(name):
            return (
                value(name, "FY2026")
                / value(name, "FY2025") - 1
            ) * 100

        def average(name):
            return sum(
                value(name, year) for year in years
            ) / 2

        ratios = {
            "revenue_growth_pct": growth("revenue"),
            "net_income_growth_pct": growth("net_income"),
            "loan_book_growth_pct": growth("loans"),
            "impairment_expense_growth_pct": growth("impairment_expense"),
            "consolidated_roa_pct": (
                value("net_income", "FY2026")
                / average("total_assets") * 100
            ),
            "consolidated_roe_using_calculated_equity_pct": (
                value("net_income", "FY2026")
                / average("calculated_total_equity") * 100
            ),
            "equity_to_assets_pct": (
                value("calculated_total_equity", "FY2026")
                / value("total_assets", "FY2026") * 100
            ),
            "impairment_to_average_net_loans_pct": (
                value("impairment_expense", "FY2026")
                / average("loans") * 100
            ),
        }

        ratios = {
            name: str(number.quantize(Decimal("0.0001")))
            for name, number in ratios.items()
        }


    report = {
        "schema_version": 1,
        "ticker": "BAJFINANCE",
        "source_url": SOURCE_URL,
        "acquisition_method": "operator_supplied_pdf",
        "exchange": "NSE",
        "business_type": "nbfc",
        "currency": "INR",
        "unit": "crore",
        "source_hash": source_hash,
        "extracted_text_hash": text_hash,
        "metric_count": len(metrics),
        "metrics": metrics,
        "accounting_checks": checks,
        "balance_sheet_status": balance_status,
        "historical_nbfc_ratios": ratios,
        "limitations": [
            "Operator-supplied public filing.",
            "Historical research candidates only.",
            "Calculated equity is separately classified.",
            "Impairment ratio is not regulatory credit cost.",
            "No industrial FCFF valuation.",
        ],
        "source_origin_independently_verified": False,
        "financial_evidence_verified": False,
        "authorized_for_valuation": False,
        "authorized_for_buffett": False,
    }


    return report
