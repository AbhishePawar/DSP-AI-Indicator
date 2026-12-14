"""Automatically recover document candidates from server-approved PDF routes.

URLs and hashes are approved out of band. Request bodies and model discovery
cannot add routes. Only exact security, period, basis and duration matches
are used. Raw PDF bytes are not persisted by this provider.
"""
from dataclasses import dataclass
from datetime import date
from hashlib import sha256
import json
import re
from urllib.parse import urlsplit

from .amfi_identity import valid_isin
from .multi_document_research import ResearchIdentity, validate_identity, merge_document_results
from .financial_document_pipeline import process_financial_pages
from .financial_currency_encoding import CurrencyEncodingProfile
from .selective_pdf_extraction import extract_selected_pages
from .unified_research_recovery import RecoveryProvider, ProviderOutput
from .url_safety import DefaultSafeHttpFetcher, UrlSafetyPolicy

CATEGORIES = (
    "issuer_annual_report", "issuer_financial_results", "issuer_disclosure",
    "exchange_filing", "exchange_debt_filing", "annual_report",
    "trust_disclosure", "regulatory_disclosure", "asset_manager", "scheme_factsheet",
)


@dataclass(frozen=True, slots=True)
class ApprovedPdfRoute:
    identity: ResearchIdentity
    period_start: date | None
    url: str
    document_sha256: str
    pages: tuple[int, ...]
    source_category: str
    review_reference: str
    currency_glyphs: tuple[str, ...] = ()


def _url_ok(url):
    if not isinstance(url, str) or not 1 <= len(url) <= 4096 or re.search(r"[\x00-\x20\\]", url):
        return False
    try:
        p = urlsplit(url)
        return (p.scheme == "https" and bool(p.hostname)
                and p.username is None and p.password is None
                and p.port in (None, 443) and not p.query and not p.fragment
                and p.path.lower().endswith(".pdf"))
    except ValueError:
        return False


def validate_route(route):
    if not isinstance(route, ApprovedPdfRoute):
        raise ValueError("Invalid reviewed route")
    validate_identity(route.identity)
    if (not valid_isin(route.identity.isin)
            or route.period_start is not None and
            (type(route.period_start) is not date or route.period_start >= route.identity.period_end)
            or not _url_ok(route.url)
            or not re.fullmatch(r"[0-9a-f]{64}", route.document_sha256)
            or route.source_category not in CATEGORIES
            or not isinstance(route.review_reference, str)
            or not 1 <= len(route.review_reference.strip()) <= 500
            or not isinstance(route.pages, tuple) or not 1 <= len(route.pages) <= 8
            or any(type(p) is not int or not 1 <= p <= 2000 for p in route.pages)
            or len(set(route.pages)) != len(route.pages)
            or not isinstance(route.currency_glyphs, tuple) or len(route.currency_glyphs) > 4
            or any(not isinstance(g, str) or not 1 <= len(g) <= 4 or g.isspace()
                   for g in route.currency_glyphs)):
        raise ValueError("Invalid reviewed route configuration")


def _unique(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate route field")
        result[key] = value
    return result


def load_approved_routes(raw):
    if not isinstance(raw, str) or len(raw) > 65536:
        raise ValueError("Invalid route configuration")
    rows = json.loads(raw, object_pairs_hook=_unique)
    if not isinstance(rows, list) or len(rows) > 32:
        raise ValueError("Invalid route collection")
    routes = []
    seen = set()
    required = {"identity", "period_start", "url", "document_sha256", "pages",
                "source_category", "review_reference"}
    for row in rows:
        if not isinstance(row, dict) or not required <= row.keys() or row.keys() - required - {"currency_glyphs"}:
            raise ValueError("Invalid route fields")
        identity = dict(row["identity"])
        identity["period_end"] = date.fromisoformat(identity["period_end"])
        if not isinstance(row["pages"], list) or not isinstance(row.get("currency_glyphs", []), list):
            raise ValueError("Invalid route arrays")
        route = ApprovedPdfRoute(
            ResearchIdentity(**identity),
            date.fromisoformat(row["period_start"]) if row["period_start"] is not None else None,
            row["url"], row["document_sha256"], tuple(row["pages"]),
            row["source_category"], row["review_reference"], tuple(row.get("currency_glyphs", [])),
        )
        validate_route(route)
        key = (route.identity, route.period_start, route.document_sha256)
        if key in seen:
            raise ValueError("Duplicate reviewed document")
        seen.add(key)
        routes.append(route)
    return tuple(routes)


def approved_pdf_provider(identity, period_start, routes, *, known_hashes=(),
                          fetcher=None, extractor=None):
    """One approved document attempt per invocation; no retry or redirect."""
    validate_identity(identity)
    if not isinstance(routes, tuple) or len(routes) > 32:
        raise ValueError("Invalid approved routes")
    for route in routes:
        validate_route(route)
    eligible = tuple(r for r in routes if r.identity == identity
                     and r.period_start == period_start
                     and r.document_sha256 not in known_hashes)
    if not eligible:
        return None

    def collect(request, requirements):
        if request != identity:
            return ProviderOutput()
        categories = {category for item in requirements for category in item.preferred_sources}
        route = next((r for r in eligible if r.source_category in categories), None)
        if route is None:
            return ProviderOutput()
        client = fetcher if fetcher is not None else DefaultSafeHttpFetcher(
            policy=UrlSafetyPolicy(timeout_seconds=15, max_body_bytes=20_000_000, max_redirects=0))
        response, raw = client.fetch_raw(route.url)
        if (response.status_code != 200 or response.url != route.url
                or response.final_url != route.url or response.redirect_chain
                or response.content_type.split(";")[0].strip().lower() != "application/pdf"
                or not isinstance(raw, bytes) or not 0 < len(raw) <= 20_000_000
                or not raw.startswith(b"%PDF-")
                or sha256(raw).hexdigest() != route.document_sha256
                or response.content_hash != route.document_sha256):
            raise ValueError("Reviewed PDF integrity mismatch")
        extract = extractor if extractor is not None else extract_selected_pages
        pages = extract(raw, route.document_sha256, route.pages, mode="layout")
        if (pages.document_sha256 != route.document_sha256
                or pages.authorized_for_valuation is not False
                or pages.financial_metrics_verified is not False
                or any(p.page_number not in route.pages for p in pages.pages)):
            raise ValueError("Invalid selected page output")
        profile = (CurrencyEncodingProfile(route.document_sha256, identity.currency,
                                           route.currency_glyphs, route.review_reference)
                   if route.currency_glyphs else None)
        result = process_financial_pages(
            pages.pages, document_sha256=route.document_sha256,
            symbol=identity.symbol, exchange=identity.exchange, isin=identity.isin,
            currency=identity.currency, asset_class=identity.asset_class, subtype=identity.subtype,
            source_url=route.url, period_end=identity.period_end, accounting_basis=identity.accounting_basis,
            encoding_profile=profile, unavailable_pages=pages.unavailable_pages,
        )
        merge_document_results(identity, (result,))
        if not result.observations and not result.conflicting_keys:
            return ProviderOutput()
        return ProviderOutput(documents=(result,))

    return RecoveryProvider("approved_public_pdf", tuple(dict.fromkeys(r.source_category for r in eligible)), collect)
