"""Section-aware extraction preserving original evidence."""

from dataclasses import replace
from hashlib import sha256
import re

from dsp_platform.research_retrieval.financial_metric_extraction import (
    MetricRule,
    extract_financial_metrics,
)


SECTION_HEADERS = {
    "assets": "assets",
    "capital and liabilities": "capital_and_liabilities",
    "capital & liabilities": "capital_and_liabilities",
    "equity and liabilities": "capital_and_liabilities",
    "equity & liabilities": "capital_and_liabilities",
}


def normalized(value):

    return " ".join(
        value.casefold().split()
    )


def section_bounds(text):

    sections = {}

    offset = 0

    active = None

    for line in text.splitlines(keepends=True):

        label = normalized(line)

        if label in SECTION_HEADERS:

            if active is not None:

                sections[active][1] = offset

            active = SECTION_HEADERS[label]

            if active in sections:

                return {}

            sections[active] = [
                offset + len(line),
                len(text),
            ]

        offset += len(line)

    return {
        name: tuple(bounds)
        for name, bounds in sections.items()
    }


def extract_section_totals(page, context):

    if context.statement_type != "balance_sheet":

        return ()

    if (
        page.document_sha256 != context.document_sha256
        or page.text_sha256 != context.text_sha256
        or page.page_number != context.physical_page
        or sha256(page.text.encode()).hexdigest()
            != page.text_sha256
    ):

        raise ValueError("Invalid section evidence")

    sections = section_bounds(page.text)

    if set(sections) != {
        "assets",
        "capital_and_liabilities",
    }:

        return ()

    observations = []

    for section, metric in (
        ("assets", "total_assets"),
        (
            "capital_and_liabilities",
            "total_capital_and_liabilities",
        ),
    ):

        start, end = sections[section]

        text = page.text[start:end]

        digest = sha256(
            text.encode()
        ).hexdigest()

        scoped_page = replace(
            page,
            text=text,
            text_sha256=digest,
        )

        scoped_context = replace(
            context,
            text_sha256=digest,
        )

        result = extract_financial_metrics(
            scoped_page,
            scoped_context,
            (
                MetricRule(
                    metric,
                    "balance_sheet",
                    ("Total",),
                    False,
                ),
            ),
        )

        for item in result.observations:

            restored = replace(
                item,
                text_sha256=page.text_sha256,
                text_offset=(
                    item.text_offset + start
                ),
            )

            assert page.text[
                restored.text_offset:
                restored.text_offset
                + len(restored.excerpt)
            ] == restored.excerpt

            observations.append(restored)

    return tuple(observations)
