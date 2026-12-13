"""Server-side deterministic research adapters. Candidates are not valuation inputs."""
from decimal import Decimal
from contracts.enums import AssetClass
from .ai_research_orchestrator import Candidate
from .amfi_identity import valid_isin, reconcile_amfi_nav
from .amfi_nav import AmfiNavService, AMFI_URL
from .sec_company_facts import SecCompanyFactsService, ISSUERS

class AmfiResearchProvider:
    provider_id = "amfi"

    def __init__(self, catalog, service=None):
        self.catalog = catalog
        self.service = service if service is not None else AmfiNavService()

    def collect(self, request, metrics):
        if (request.asset_class != AssetClass.FUND or request.exchange != "AMFI"
                or request.currency != "INR" or not valid_isin(request.isin)
                or "nav" not in metrics or not request.symbol.isascii()
                or not request.symbol.isdigit()):
            return ()
        snapshot = self.service.acquire()
        if snapshot.get("source_url") != AMFI_URL:
            return ()
        row = reconcile_amfi_nav(snapshot, self.catalog)["records"].get(request.symbol)
        if not row or row["nav_date"] != request.period_end.isoformat():
            return ()
        if request.isin != row.get("isin_growth_or_payout"):
            return ()
        value = Decimal(row["nav"])
        if not value.is_finite() or value <= 0:
            return ()
        return (Candidate(request, "nav", value, "INR per unit", AMFI_URL,
                          "scheme " + request.symbol + "; date " + row["nav_date"],
                          "instrument"),)

# Exact IFRS concepts only. No inferred totals or implicit currency conversion.
_CONCEPTS = {
    "Revenue": ("revenue", True),
    "ProfitLoss": ("net_profit", True),
    "Assets": ("total_assets", False),
    "Liabilities": ("total_liabilities", False),
    "Equity": ("equity", False),
    "CashFlowsFromUsedInOperatingActivities": ("operating_cash_flow", True),
    "PurchaseOfPropertyPlantAndEquipment": ("capital_expenditure", True),
}

class SecResearchProvider:
    provider_id = "sec_company_facts"

    def __init__(self, service=None):
        self.service = service if service is not None else SecCompanyFactsService()

    def collect(self, request, metrics):
        issuer = ISSUERS.get((request.exchange, request.symbol))
        if (request.asset_class != AssetClass.EQUITY or not issuer
                or request.isin != issuer["isin"] or not valid_isin(request.isin)
                or request.currency != "INR"
                or (request.period_end.month, request.period_end.day) != (3,31)):
            return ()
        data = self.service.acquire(request.symbol, exchange=request.exchange,
                                    fiscal_year=request.period_end.year)
        expected_url = "https://data.sec.gov/api/xbrl/companyfacts/CIK" + issuer["cik"] + ".json"
        if (data.get("source_url") != expected_url or data.get("isin") != request.isin
                or data.get("ticker") != request.symbol or data.get("exchange") != request.exchange
                or data.get("cik") != issuer["cik"]
                or data.get("fiscal_year") != request.period_end.year):
            return ()
        start = f"{request.period_end.year-1}-04-01"
        end = request.period_end.isoformat()
        blocked = {(x.get("concept"), x.get("unit"), x.get("start"), x.get("end"))
                   for x in data.get("conflicts", ()) if x.get("taxonomy") == "ifrs-full"}
        found = []
        for fact in data.get("facts", ()):
            concept = fact.get("concept")
            mapping = _CONCEPTS.get(concept)
            if not mapping or fact.get("taxonomy") != "ifrs-full":
                continue
            metric, duration = mapping
            key = (concept, fact.get("unit"), fact.get("start"), fact.get("end"))
            if (metric not in metrics or fact.get("unit") != request.currency
                    or fact.get("end") != end or fact.get("start") != (start if duration else None)
                    or key in blocked or fact.get("accession") != data["filing"]["accession"]):
                continue
            value = Decimal(fact["value"])
            if not value.is_finite():
                continue
            found.append(Candidate(request, metric, value, request.currency, expected_url,
                         "ifrs-full:" + concept + "; " + fact["accession"] + "; " + end,
                         "unknown"))
        return tuple(found)
