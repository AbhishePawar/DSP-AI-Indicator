"""Shared instrument identity policy for analytical entry points.

Reference identity is discovery evidence, not independent verification.
No market-data or financial-statement authority is granted here.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum

from contracts.enums import AssetClass

from dsp_platform.asset_resolution import (
    AssetIdentity,
    AssetResolutionService,
    get_asset_resolver,
)


class IdentityStatus(str, Enum):
    UNRESOLVED = "unresolved"
    AMBIGUOUS = "ambiguous"
    CONFLICT = "conflict"
    REFERENCE_CANDIDATE = "reference_candidate"
    UNSUPPORTED_METHODOLOGY = "unsupported_methodology"
    LEGACY_IDENTITY = "legacy_identity"


@dataclass(frozen=True, slots=True)
class AnalysisIdentityDecision:

    query: str
    identity: AssetIdentity | None
    status: IdentityStatus
    reason: str

    @property
    def independently_verified(self) -> bool:
        # This policy has no independent evidence verifier yet.
        # Never promote static or catalog provenance to verified.
        return False

    @property
    def allows_authoritative_valuation(self) -> bool:
        return False

    @property
    def allows_authoritative_buffett(self) -> bool:
        return False

    @property
    def requires_identity_research(self) -> bool:
        return self.status in {
            IdentityStatus.UNRESOLVED,
            IdentityStatus.AMBIGUOUS,
            IdentityStatus.REFERENCE_CANDIDATE,
            IdentityStatus.LEGACY_IDENTITY,
        }

    def to_public_dict(self) -> dict:
        identity = None

        if self.identity is not None:
            identity = self.identity.to_dict()

            # Legacy resolver eligibility is not independent
            # identity verification.
            identity["legacy_identity_verified"] = (
                self.identity.identity_verified
            )

            identity["identity_verified"] = False
            identity["independently_verified"] = False

            # Use the actual AssetIdentity serialization contract.
            eligibility = identity["analytical_eligibility"]

            identity["analytical_eligibility"] = {
                key: False
                for key in eligibility
            }

            # Evidence discovery remains available without
            # authoritative valuation or market-data eligibility.
            identity["analytical_eligibility"]["ai_research"] = True

        return {
            "query": self.query,
            "status": self.status.value,
            "reason": self.reason,
            "identity": identity,
            "independently_verified": (
                self.independently_verified
            ),
            "allows_authoritative_valuation": (
                self.allows_authoritative_valuation
            ),
            "allows_authoritative_buffett": (
                self.allows_authoritative_buffett
            ),
            "requires_identity_research": (
                self.requires_identity_research
            ),
        }


def canonical_exchange(value: str | None) -> str:
    normalized = str(value or "").strip().upper()

    return {
        "NSE_EQ": "NSE",
        "BSE_EQ": "BSE",
    }.get(normalized, normalized)


def assess_analysis_identity(
    query: str,
    *,
    exchange: str | None = None,
    currency: str = "INR",
    requested_asset_class: AssetClass | None = None,
    resolver: AssetResolutionService | None = None,
) -> AnalysisIdentityDecision:

    cleaned = str(query or "").strip()

    venue = canonical_exchange(exchange)

    trading_currency = str(
        currency or ""
    ).strip().upper()

    def result(status, reason, identity=None):
        return AnalysisIdentityDecision(
            query=cleaned,
            identity=identity,
            status=status,
            reason=reason,
        )

    if not cleaned:
        return result(
            IdentityStatus.UNRESOLVED,
            "Instrument query is empty.",
        )

    if (
        venue in {"NSE", "BSE", "AMFI"}
        and trading_currency != "INR"
    ):
        return result(
            IdentityStatus.CONFLICT,
            "Indian instrument trading currency must be INR.",
        )

    service = (
        resolver
        if resolver is not None
        else get_asset_resolver()
    )

    identity = service.resolve(
        cleaned,
        preferred_exchange=venue or None,
        currency=trading_currency,
    )

    if identity is None:
        return result(
            IdentityStatus.UNRESOLVED,
            "No matching instrument identity.",
        )

    if (
        canonical_exchange(identity.exchange)
        in {"NSE", "BSE", "AMFI"}
        and trading_currency != "INR"
    ):
        return result(
            IdentityStatus.CONFLICT,
            "Resolved Indian instrument requires INR.",
            identity,
        )

    if identity.ambiguous:
        return result(
            IdentityStatus.AMBIGUOUS,
            "Multiple instrument identities match.",
            identity,
        )

    if venue and (
        canonical_exchange(identity.exchange) != venue
    ):
        return result(
            IdentityStatus.CONFLICT,
            "Resolved exchange conflicts with request.",
            identity,
        )

    if (
        str(identity.currency or "").strip().upper()
        != trading_currency
    ):
        return result(
            IdentityStatus.CONFLICT,
            "Resolved currency conflicts with request.",
            identity,
        )

    if (
        requested_asset_class is not None
        and identity.asset_class is not None
        and identity.asset_class is not requested_asset_class
    ):
        return result(
            IdentityStatus.CONFLICT,
            "Requested asset class conflicts with identity.",
            identity,
        )

    if identity.reference_category is not None:

        if identity.reference_category != "equity_candidate":
            return result(
                IdentityStatus.UNSUPPORTED_METHODOLOGY,
                "Instrument is not an ordinary equity candidate.",
                identity,
            )

        return result(
            IdentityStatus.REFERENCE_CANDIDATE,
            "Reference candidate requires independent verification.",
            identity,
        )

    if (
        identity.asset_class is not None
        and identity.asset_class is not AssetClass.EQUITY
    ):
        return result(
            IdentityStatus.UNSUPPORTED_METHODOLOGY,
            "Ordinary equity valuation is inappropriate.",
            identity,
        )

    if not identity.identity_verified:
        return result(
            IdentityStatus.UNRESOLVED,
            "Identity lacks sufficient supporting evidence.",
            identity,
        )

    return result(
        IdentityStatus.LEGACY_IDENTITY,
        "Static identity requires independent verification.",
        identity,
    )
