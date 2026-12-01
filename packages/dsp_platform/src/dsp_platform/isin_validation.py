"""Normalize ISIN input and reuse the existing checksum validator.

A valid checksum does not establish security ownership,
listing status or analytical eligibility.
"""

from dsp_platform.research_retrieval.amfi_identity import (
    valid_isin as _strict_valid_isin,
)


def valid_isin(value: str | None) -> bool:
    if not isinstance(value, str):
        return False

    return _strict_valid_isin(value.strip().upper())
