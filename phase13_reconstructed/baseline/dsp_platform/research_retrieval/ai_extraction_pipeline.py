"""Private, bounded extraction orchestration. No valuation or source approval.

Caller must independently authorize document processing and provider spending.
This is a call-count budget, not a monetary or token budget.
"""
from dataclasses import dataclass

from .ai_financial_extraction import ExtractedCandidate, extract_candidates
from .models import FetchedDocument
from .ai_research_orchestrator import ResearchRequest


@dataclass(frozen=True, slots=True)
class ExtractionBatch:
    candidates: tuple[ExtractedCandidate, ...]
    attempts: tuple[tuple[str, str], ...]
    missing_candidate_metrics: tuple[str, ...]
    financial_metrics_verified: bool = False
    authorized_for_valuation: bool = False


def extract_with_providers(request, documents, providers, *,
                           allow_model_processing=False, max_calls=4):
    """Try complementary documents and providers, preserving conflicting claims.

    Providers implement the existing AIProvider.complete contract. Documents
    must be supplied by a trusted server-side acquisition workflow. No tools
    are exposed. Results remain private candidates even if models agree.
    """
    if not isinstance(request, ResearchRequest):
        raise ValueError("invalid research request")
    if type(max_calls) is not int or not 1 <= max_calls <= 8:
        raise ValueError("invalid call budget")
    required = request.required_metrics()
    if allow_model_processing is not True:
        return ExtractionBatch((), (), required)
    if not isinstance(documents, tuple) or not isinstance(providers, tuple):
        raise ValueError("bounded tuple inputs required")
    candidates = []
    attempts = []
    seen = set()
    calls = 0
    for doc in documents[:8]:
        if not isinstance(doc, FetchedDocument):
            continue
        for provider in providers[:4]:
            if calls >= max_calls:
                break
            provider_id = getattr(provider, "provider_id", "")
            if not isinstance(provider_id, str) or provider_id not in {"openai", "gemini", "anthropic", "deepseek"}:
                continue
            invoked = False
            def complete(instruction, data):
                nonlocal calls, invoked
                calls += 1
                invoked = True
                result = provider.complete(
                    prompt_parts=(instruction, data),
                    evidence_catalog=(),
                    tool_manifest=(),
                )
                if result.status != "complete" or result.requested_calls:
                    return None
                return result.text
            batch = extract_candidates(
                request, doc, complete, allow_model_processing=True)
            if invoked:
                attempts.append((provider_id, "candidates" if batch else "empty_or_failed"))
            for item in batch:
                key = (item.document_hash, item.text_hash, item.metric,
                       item.value, item.unit, item.accounting_basis, item.excerpt)
                if key not in seen:
                    seen.add(key)
                    candidates.append(item)
        if calls >= max_calls:
            break
    present = {item.metric for item in candidates}
    return ExtractionBatch(tuple(candidates), tuple(attempts),
                           tuple(m for m in required if m not in present))


def configured_extraction_providers(registry, order=("openai", "gemini")):
    """Reuse existing registry; caller controls provider order and permissions."""
    from llm_adapters.orchestrator.provider import AdapterBackedAIProvider
    if not isinstance(order, tuple) or len(order) > 4 or any(
        p not in {"openai", "gemini", "anthropic", "deepseek"} for p in order
    ) or len(set(order)) != len(order):
        raise ValueError("invalid provider order")
    result = []
    for name in order:
        adapter = registry.get(name)
        if adapter is not None and adapter.is_configured():
            result.append(AdapterBackedAIProvider(adapter))
    return tuple(result)
