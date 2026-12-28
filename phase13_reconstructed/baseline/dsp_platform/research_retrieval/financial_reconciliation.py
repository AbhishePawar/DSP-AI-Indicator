"""Conservative multi-source reconciliation of independently eligible evidence.

Inputs must originate from the server-side governed evidence pipeline, never
from AI candidates or a customer payload. This module does not grant authority.
"""
from dataclasses import dataclass
from datetime import date
from decimal import Decimal, InvalidOperation

from .ai_research_orchestrator import ResearchRequest
from .financial_eligibility import financial_evidence_rejection_reason
from .models import ResearchEvidenceRecord


@dataclass(frozen=True, slots=True)
class MetricRequirement:
    metric: str
    units: str
    period: str
    period_start: date | None
    accounting_basis: str


@dataclass(frozen=True, slots=True)
class ContextualEvidence:
    request: ResearchRequest
    period_start: date | None
    accounting_basis: str
    record: ResearchEvidenceRecord


@dataclass(frozen=True, slots=True)
class ReconciledMetric:
    metric: str
    status: str
    value: Decimal | None
    evidence_ids: tuple[str, ...]
    source_urls: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class Reconciliation:
    metrics: tuple[ReconciledMetric, ...]
    missing_metrics: tuple[str, ...]
    conflicting_metrics: tuple[str, ...]
    authorized_for_valuation: bool = False


def reconcile(request, requirements, evidence):
    """Exact comparison in caller-specified units; no implicit unit conversion.

    Full identity, fiscal duration and accounting basis are supplied by a
    trusted caller, not inferred from record ticker alone. Missing evidence
    remains missing. Any eligible disagreement blocks the affected metric.
    """
    if not isinstance(request, ResearchRequest):
        raise ValueError("invalid request")
    if not isinstance(requirements, tuple) or not 1 <= len(requirements) <= 64:
        raise ValueError("invalid requirements")
    if not isinstance(evidence, tuple) or len(evidence) > 2048:
        raise ValueError("invalid evidence set")
    if any(not isinstance(e, ContextualEvidence) or
           not isinstance(e.record, ResearchEvidenceRecord) for e in evidence):
        raise ValueError("invalid evidence item")
    seen = set()
    results = []
    for req in requirements:
        if (not isinstance(req, MetricRequirement)
                or req.metric not in request.required_metrics()
                or req.metric in seen
                or not isinstance(req.units, str) or not req.units.strip()
                or not isinstance(req.period, str) or not req.period.strip()
                or req.accounting_basis not in {"consolidated", "standalone", "instrument"}
                or (req.period_start is not None and
                    (type(req.period_start) is not date or req.period_start > request.period_end))):
            raise ValueError("invalid metric requirement")
        seen.add(req.metric)
        valid = []
        blocked = []
        for item in evidence:
            r = item.record
            if (item.request != request or item.period_start != req.period_start
                    or item.accounting_basis != req.accounting_basis):
                continue
            if (str(r.metric_name or "").strip().casefold() != req.metric.casefold()
                    or str(r.units or "").strip().casefold() != req.units.strip().casefold()
                    or str(r.provenance.effective_period or "").strip().casefold() != req.period.strip().casefold()
                    or str(r.ticker).strip().casefold() != request.symbol.strip().casefold()):
                continue
            reason = financial_evidence_rejection_reason(
                r, ticker=request.symbol, metric_name=req.metric,
                period=req.period, units=req.units)
            if reason:
                if r.conflicts_with or r.status.value == "conflicting":
                    blocked.append(r)
                continue
            try:
                value = Decimal(str(r.metric_value))
            except (InvalidOperation, ValueError):
                continue
            if value.is_finite():
                valid.append((value, r))
        records = [r for _, r in valid] + blocked
        values = {v for v, _ in valid}
        status = "conflicting" if blocked or len(values) > 1 else (
            "eligible_for_review" if values else "missing")
        results.append(ReconciledMetric(
            req.metric, status, next(iter(values)) if status == "eligible_for_review" else None,
            tuple(sorted({r.evidence_id for r in records})),
            tuple(sorted({r.provenance.canonical_url for r in records})),
        ))
    return Reconciliation(tuple(results),
                          tuple(r.metric for r in results if r.status == "missing"),
                          tuple(r.metric for r in results if r.status == "conflicting"))
