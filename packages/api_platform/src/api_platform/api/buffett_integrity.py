"""Fail-closed investment presentation eligibility."""
from __future__ import annotations
import math
from typing import Any


def positive_number(value: Any) -> bool:
    return (isinstance(value, (int, float)) and not isinstance(value, bool)
            and math.isfinite(value) and value > 0)


def eligible_buffett_payload(payload: Any) -> bool:
    if not isinstance(payload, dict):
        return False
    source = payload.get("source_evidence")
    valuation = payload.get("server_valuation")
    recommendation = payload.get("recommendation_summary")
    summaries = payload.get("stage_summaries")
    if not all(isinstance(item, dict) for item in (source, valuation, recommendation)):
        return False
    if not isinstance(summaries, list):
        return False
    stages = {item.get("stage"): item for item in summaries
              if isinstance(item, dict) and isinstance(item.get("stage"), str)}
    required = ("financial", "valuation", "business_quality_aggregator", "investment_recommendation")
    return (
        payload.get("ok") is True
        and source.get("authenticated") is True
        and source.get("share_count_verified") is True
        and source.get("shares_source") == "verified_source"
        and valuation.get("authority") == "server"
        and positive_number(valuation.get("current_market_price"))
        and positive_number(valuation.get("intrinsic_value_per_share"))
        and all(payload.get(name) is True for name in (
            "has_financial_analysis", "has_valuation", "has_business_quality",
            "has_investment_recommendation"))
        and isinstance(recommendation.get("decision"), str)
        and bool(recommendation["decision"].strip())
        and all(stages.get(name, {}).get("status") == "succeeded"
                and stages.get(name, {}).get("has_result") is True for name in required)
    )
