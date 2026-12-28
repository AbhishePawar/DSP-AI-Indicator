"""Independent, non-investment financial research boundary."""

from __future__ import annotations

import math
import os
from datetime import date
from typing import Any

from fastapi import HTTPException

from api_platform.api.composition_schemas import (
    AnalyseRequest,
    AnalyseResponse,
)

from data_engine.connector_framework.production_profile import (
    classify_provider_id,
)

from dsp_platform.composition.authenticated_valuation import (
    _fetch_statements,
    _canonical_valuation_exchange,
    _assert_valuation_exchange,
    _select_homogeneous_periods,
)

from dsp_platform.composition.financial_integrity import (
    assert_statement_basis,
    assert_unit_homogeneous,
    assert_duplicate_periods,
    normalize_periods_to_actual,
    assert_profitability_sanity,
    assert_cash_flow_integrity,
    assert_balance_sheet_integrity,
)


def independent_simple_research_enabled() -> bool:
    return os.getenv(
        "DSP_SIMPLE_RESEARCH_INDEPENDENT", ""
    ).strip().lower() in {
        "1", "true", "yes", "on"
    }


def _assert_finite(value: Any) -> None:
    if isinstance(value, dict):
        for item in value.values():
            _assert_finite(item)
    elif isinstance(value, (list, tuple)):
        for item in value:
            _assert_finite(item)
    elif isinstance(value, float):
        if not math.isfinite(value):
            raise ValueError("Non-finite financial data")


def load_statement_research(
    ticker: str,
    exchange: str,
) -> dict[str, Any]:
    """Retrieve and validate statements without requiring quotes."""

    currency_hint = {
        "NSE": "INR",
        "BSE": "INR",
        "NYSE": "USD",
        "NASDAQ": "USD",
        "AMEX": "USD",
    }.get(exchange)

    if currency_hint is None:
        raise ValueError("Unsupported market context")

    statements = _fetch_statements(
        ticker,
        exchange=exchange,
        currency=currency_hint,
        statement_service=None,
        get_statements=None,
    )

    _assert_valuation_exchange(
        exchange,
        statements.identity.exchange,
        connector="statement",
    )

    if statements.identity.symbol.strip().upper() != ticker:
        raise ValueError("Statement identity mismatch")

    provider_id = statements.provenance.provider_id

    if (
        not provider_id.strip()
        or classify_provider_id(provider_id)
        != "PRODUCTION_CANDIDATE"
    ):
        raise ValueError("Unsupported statement provider")

    selected = _select_homogeneous_periods(
        statements.periods
    )

    basis = assert_statement_basis(selected)
    source_unit = assert_unit_homogeneous(selected)

    assert_duplicate_periods(selected)

    selected = normalize_periods_to_actual(
        selected,
        source_unit=source_unit,
    )

    currencies = {
        str(p.reporting_currency or "").strip().upper()
        for p in selected
    }

    if len(currencies) != 1:
        raise ValueError("Mixed reporting currencies")

    reporting_currency = next(iter(currencies))

    if (
        len(reporting_currency) != 3
        or not reporting_currency.isascii()
        or not reporting_currency.isalpha()
    ):
        raise ValueError("Invalid reporting currency")

    periods = []

    for period in selected:
        if period.period_end > date.today():
            raise ValueError("Future statement period")

        assert_profitability_sanity(period)
        assert_cash_flow_integrity(period)
        assert_balance_sheet_integrity(period)

        data = period.to_public_dict()

        # Provider ratios are not independently verified here.
        data.pop("ratios", None)

        _assert_finite(data)

        periods.append(data)

    return {
        "ticker": ticker,
        "exchange": exchange,
        "isin": statements.identity.isin,
        "currency": reporting_currency,
        "statement_basis": basis,
        "unit_scale": "actual",
        "periods": periods,
        "evidence_class": "authenticated_statement_research",
        "authenticated_provider": True,
        "financial_evidence_verified": False,
        "authorized_for_valuation": False,
        "source": {
            "provider_id": provider_id,
            "source_type": statements.provenance.source_type,
            "retrieved_at":
                statements.provenance.retrieved_at.isoformat(),
        },
        "limitations": [
            "Provider statements passed structural integrity checks.",
            "Independent evidence verification remains required.",
            "Market quotes are not required for this research.",
            "No valuation or investment recommendation authorized.",
        ],
    }


def build_simple_research_response(
    body: AnalyseRequest,
    *,
    actor: dict[str, Any],
    api_version: str,
    correlation_id: str | None,
) -> AnalyseResponse:
    """Return financial research without valuation or AI execution."""

    if not str(actor.get("user_id") or "").strip():
        raise HTTPException(
            status_code=401,
            detail="Authentication required",
        )

    ticker = body.ticker.strip().upper()
    exchange = _canonical_valuation_exchange(
        body.exchange
    )

    suffix = (
        "NSE" if ticker.endswith(".NS")
        else "BSE" if ticker.endswith(".BO")
        else ""
    )

    research = None
    reason = "FINANCIAL_EVIDENCE_UNAVAILABLE"

    if suffix:
        if exchange and exchange != suffix:
            raise HTTPException(
                status_code=422,
                detail="Conflicting security identity",
            )

        ticker = ticker[:-3]
        exchange = suffix

    if not exchange or not ticker:
        reason = "SECURITY_IDENTITY_REQUIRED"

    elif (
        exchange == "NSE"
        and ticker in {"INFY", "HDFCBANK"}
    ):
        # Reuse the existing bounded historical research service.
        from api_platform.api.routers.analysis import (
            HistoricalFinancialResearchRequest,
            analyze_historical_financials,
        )

        try:
            envelope = analyze_historical_financials(
                HistoricalFinancialResearchRequest(
                    ticker=ticker,
                    exchange=exchange,
                    fiscal_year=2026,
                ),
                auth=actor,
            )

            candidate = envelope.get("payload")

            if (
                envelope.get("ok") is True
                and isinstance(candidate, dict)
                and candidate.get("ticker") == ticker
                and candidate.get("exchange") == exchange
                and candidate.get("authenticated_provider") is False
                and candidate.get("financial_evidence_verified") is False
                and candidate.get("authorized_for_valuation") is False
            ):
                _assert_finite(candidate)
                research = candidate

        except HTTPException as exc:
            if exc.status_code in {401, 403, 429}:
                raise
        except (ValueError, OSError):
            pass

    else:
        try:
            research = load_statement_research(
                ticker, exchange
            )

        except Exception:
            # Do not expose provider credentials or raw exceptions.
            research = None

    available = research is not None

    limitations = (
        list(research.get("limitations", []))
        if available
        else ["Financial research evidence is unavailable."]
    )

    return AnalyseResponse(
        ok=available,
        capability="simple_financial_research",
        api_version=api_version,
        correlation_id=correlation_id,
        mode="simple",
        limitations=limitations,
        errors=[] if available else [reason],
        payload={
            "ok": available,
            "ticker": ticker,
            "exchange": exchange or None,
            "research_status":
                "research_only" if available else "unavailable",
            "financial_research": research,
            "has_financial_analysis": False,
            "has_valuation": False,
            "has_business_quality": False,
            "has_investment_recommendation": False,
            "has_investment_committee": False,
            "authorized_for_valuation": False,
            "authorized_for_recommendation": False,
            "ai_executed": False,
            "limitations": limitations,
        },
    )
