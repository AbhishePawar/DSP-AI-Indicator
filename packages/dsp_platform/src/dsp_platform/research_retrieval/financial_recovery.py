"""Bounded recovery using trusted server-side evidence providers.

No network or financial authority is granted here. Providers must enforce
source access, independent verification, timeouts and spending limits.
"""
from dataclasses import dataclass
from .financial_reconciliation import ContextualEvidence, Reconciliation, reconcile


@dataclass(frozen=True, slots=True)
class RecoveryResult:
    reconciliation: Reconciliation
    evidence: tuple[ContextualEvidence, ...]
    attempts: tuple[tuple[str, str], ...]
    authorized_for_valuation: bool = False


def recover(request, requirements, initial_evidence, providers, *,
            allow_recovery=False, max_calls=3):
    """Reconcile before each call and target unresolved requirements only.

    A provider implements recover(request, requirements) and returns a tuple
    of independently acquired ContextualEvidence. No model candidates accepted.
    Conflicts are retained, not silently overridden by subsequent sources.
    """
    if type(max_calls) is not int or not 1 <= max_calls <= 8:
        raise ValueError("invalid recovery budget")
    if not isinstance(providers, tuple):
        raise ValueError("providers must be a tuple")
    result = reconcile(request, requirements, initial_evidence)
    evidence = initial_evidence
    attempts = []
    if allow_recovery is not True:
        return RecoveryResult(result, evidence, ())
    for provider in providers[:max_calls]:
        unresolved = set(result.missing_metrics + result.conflicting_metrics)
        if not unresolved:
            break
        target = tuple(r for r in requirements if r.metric in unresolved)
        provider_id = getattr(provider, "provider_id", "")
        if not isinstance(provider_id, str) or not provider_id or len(provider_id) > 64:
            continue
        try:
            batch = provider.recover(request, target)
            if not isinstance(batch, tuple) or len(batch) > 128:
                raise ValueError("invalid recovery response")
            accepted = tuple(
                e for e in batch
                if isinstance(e, ContextualEvidence)
                and e.request == request
                and getattr(e.record, "metric_name", None) in unresolved
                and any(e.record.metric_name == r.metric
                        and e.period_start == r.period_start
                        and e.accounting_basis == r.accounting_basis
                        for r in target)
                and e not in evidence
            )
            # Validate the full proposed set before updating retained evidence.
            proposed = evidence + accepted
            updated = reconcile(request, requirements, proposed)
            evidence, result = proposed, updated
            attempts.append((provider_id, "evidence_received" if accepted else "empty"))
        except Exception:
            attempts.append((provider_id, "unavailable"))
    return RecoveryResult(result, evidence, tuple(attempts))
