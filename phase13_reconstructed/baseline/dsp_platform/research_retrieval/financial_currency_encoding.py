"""Reviewed document-specific currency encoding recovery."""

from dataclasses import dataclass
from hashlib import sha256
import re

from dsp_platform.research_retrieval.selective_pdf_extraction import (
    ExtractedPdfPage,
)


@dataclass(frozen=True, slots=True)
class CurrencyEncodingProfile:

    document_sha256: str

    currency: str

    glyphs: tuple[str, ...]

    review_reference: str


def recover_encoded_units(
    page: ExtractedPdfPage,
    profile: CurrencyEncodingProfile,
):

    if not isinstance(page, ExtractedPdfPage):

        raise ValueError("Invalid financial page")

    if not isinstance(profile, CurrencyEncodingProfile):

        raise ValueError("Invalid encoding profile")

    if (
        not re.fullmatch(
            r"[0-9a-f]{64}",
            profile.document_sha256,
        )
        or not re.fullmatch(
            r"[A-Z]{3}",
            profile.currency,
        )
        or not profile.review_reference.strip()
        or not isinstance(profile.glyphs, tuple)
        or not 1 <= len(profile.glyphs) <= 8
        or any(
            not isinstance(glyph, str)
            or not 1 <= len(glyph) <= 4
            or glyph.isspace()
            for glyph in profile.glyphs
        )
    ):

        raise ValueError("Invalid encoding profile")

    if (
        page.document_sha256 != profile.document_sha256
        or sha256(page.text.encode()).hexdigest()
            != page.text_sha256
    ):

        return None, ""

    aliases = "|".join(
        re.escape(glyph)
        for glyph in profile.glyphs
    )

    pattern = re.compile(
        rf"\(\s*(?:{aliases})"
        rf"\s+(?:in\s+)?"
        rf"(?P<scale>['‘’]000|"
        rf"thousands?|lakhs?|lacs?|"
        rf"crores?|millions?|billions?)"
        rf"\s*\)",
        re.IGNORECASE,
    )

    header = [
        line for line in page.text.splitlines()
        if line.strip()
    ][:25]

    candidates = {}

    for line in header:

        for match in pattern.finditer(line):

            scale = (
                match.group("scale")
                .casefold()
                .rstrip("s")
            )

            if scale in (
                "'000", "‘000", "’000"
            ):

                scale = "thousand"

            elif scale == "lac":

                scale = "lakh"

            candidates[
                (profile.currency, scale)
            ] = match.group(0)

    if len(candidates) != 1:

        return None, ""

    return next(iter(candidates.items()))
