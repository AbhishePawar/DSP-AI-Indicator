"""Bounded selective extraction from retained financial PDFs."""

from dataclasses import dataclass
from hashlib import sha256
from pathlib import Path

import json
import re
import subprocess
import sys
import threading

from dsp_platform.research_retrieval.pdf_extraction import (
    PdfExtractionError,
)

MAX_PDF_BYTES = 20_000_000

MAX_DOCUMENT_PAGES = 2000

MAX_BATCH_PAGES = 40

MAX_PAGE_TEXT = 150000

MAX_TOTAL_TEXT = 2_000_000

_SLOT = threading.BoundedSemaphore(1)


@dataclass(frozen=True, slots=True)
class ExtractedPdfPage:

    page_number: int

    text: str

    text_sha256: str

    document_sha256: str

    extraction_mode: str


@dataclass(frozen=True, slots=True)
class SelectivePdfResult:

    document_sha256: str

    total_pdf_pages: int

    pages: tuple[ExtractedPdfPage, ...]

    unavailable_pages: tuple[int, ...]

    financial_metrics_verified: bool = False

    authorized_for_valuation: bool = False


def extract_selected_pages(
    raw: bytes,
    expected_sha256: str,
    pages: tuple[int, ...],
    *,
    mode: str = "layout",
) -> SelectivePdfResult:

    if (
        not isinstance(raw, bytes)
        or not 0 < len(raw) <= MAX_PDF_BYTES
        or not raw.startswith(b"%PDF-")
    ):

        raise PdfExtractionError(
            "Invalid retained PDF"
        )

    if (
        not isinstance(expected_sha256, str)
        or not re.fullmatch(
            r"[0-9a-f]{64}",
            expected_sha256,
        )
        or sha256(raw).hexdigest() != expected_sha256
    ):

        raise PdfExtractionError(
            "Retained PDF hash mismatch"
        )

    if (
        not isinstance(pages, tuple)
        or not 1 <= len(pages) <= MAX_BATCH_PAGES
        or any(
            type(p) is not int
            or not 1 <= p <= MAX_DOCUMENT_PAGES
            for p in pages
        )
        or len(set(pages)) != len(pages)
    ):

        raise PdfExtractionError(
            "Invalid PDF page selection"
        )

    if mode not in ("plain", "layout"):

        raise PdfExtractionError(
            "Unsupported extraction mode"
        )

    if not _SLOT.acquire(blocking=False):

        raise PdfExtractionError(
            "Selective extraction capacity exhausted"
        )

    try:

        return _run(
            raw,
            expected_sha256,
            pages,
            mode,
        )

    finally:

        _SLOT.release()


def _run(raw, digest, requested, mode):

    worker = Path(__file__).with_name(
        "selective_pdf_worker.py"
    )

    try:

        result = subprocess.run(
            [
                sys.executable,
                "-I",
                str(worker),
                json.dumps(requested),
                mode,
            ],
            input=raw,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            timeout=90,
            check=False,
            env={
                "PYTHONIOENCODING": "utf-8",
            },
        )

    except (
        subprocess.TimeoutExpired,
        OSError,
    ) as exc:

        raise PdfExtractionError(
            "Selective PDF extraction unavailable"
        ) from exc

    if (
        result.returncode != 0
        or len(result.stdout) > 16_000_000
    ):

        raise PdfExtractionError(
            "Selective PDF worker failed"
        )

    try:

        output = json.loads(
            result.stdout.decode("utf-8")
        )

        count = output["total_pdf_pages"]

        if (
            type(count) is not int
            or not 1 <= count <= MAX_DOCUMENT_PAGES
        ):

            raise ValueError("Invalid page count")

        items = output["pages"]

        if (
            not isinstance(items, list)
            or len(items) > len(requested)
        ):

            raise ValueError("Invalid page output")

        extracted = []

        seen = set()

        total_chars = 0

        for item in items:

            number = item["page_number"]

            text = item["text"]

            if (
                type(number) is not int
                or number not in requested
                or number > count
                or number in seen
                or not isinstance(text, str)
                or not text.strip()
                or len(text) > MAX_PAGE_TEXT
            ):

                raise ValueError(
                    "Invalid extracted page"
                )

            total_chars += len(text)

            if total_chars > MAX_TOTAL_TEXT:

                raise ValueError(
                    "Extracted text exceeds limit"
                )

            seen.add(number)

            extracted.append(
                ExtractedPdfPage(
                    page_number=number,
                    text=text,
                    text_sha256=sha256(
                        text.encode("utf-8")
                    ).hexdigest(),
                    document_sha256=digest,
                    extraction_mode=mode,
                )
            )

        unavailable = tuple(
            p for p in requested
            if p not in seen
        )

        return SelectivePdfResult(
            document_sha256=digest,
            total_pdf_pages=count,
            pages=tuple(extracted),
            unavailable_pages=unavailable,
        )

    except (
        ValueError,
        KeyError,
        TypeError,
        UnicodeError,
    ) as exc:

        raise PdfExtractionError(
            "Invalid selective extraction output"
        ) from exc
