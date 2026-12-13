"""Single-pass resource-bounded financial PDF scanner."""

import io
import json
import resource
import signal
import sys
from hashlib import sha256
from pathlib import Path


def main():

    resource.setrlimit(
        resource.RLIMIT_AS,
        (640 * 1024 * 1024,) * 2,
    )

    resource.setrlimit(
        resource.RLIMIT_CPU,
        (240, 250),
    )

    resource.setrlimit(
        resource.RLIMIT_CORE,
        (0, 0),
    )

    signal.alarm(300)

    from pypdf import PdfReader

    from dsp_platform.research_retrieval.financial_page_discovery import (
        classify_financial_page,
    )

    from dsp_platform.research_retrieval.selective_pdf_extraction import (
        ExtractedPdfPage,
    )

    from dataclasses import asdict

    raw = sys.stdin.buffer.read(20_000_001)

    if (
        not 0 < len(raw) <= 20_000_000
        or not raw.startswith(b"%PDF-")
    ):
        raise ValueError("Invalid PDF")

    digest = sha256(raw).hexdigest()

    if len(sys.argv) != 3:
        raise ValueError("Invalid arguments")

    if digest != sys.argv[1]:
        raise ValueError("Document hash mismatch")

    max_pages = int(sys.argv[2])

    if not 1 <= max_pages <= 2000:
        raise ValueError("Invalid page limit")

    reader = PdfReader(
        io.BytesIO(raw),
        strict=True,
    )

    if reader.is_encrypted:
        raise ValueError("Encrypted PDF")

    count = len(reader.pages)

    if not 1 <= count <= 2000:
        raise ValueError("Document page limit")

    print(
        f"PDF OPENED ONCE: {count} pages",
        file=sys.stderr,
        flush=True,
    )

    candidates = []

    unavailable = []

    order = [1] + list(range(count, 1, -1))

    attempted = 0

    for number in order[:max_pages]:

        attempted += 1

        try:

            text = (
                reader.pages[number - 1]
                .extract_text()
                or ""
            )

            if (
                not text.strip()
                or len(text) > 150000
            ):
                unavailable.append(number)
                continue

            page = ExtractedPdfPage(
                page_number=number,
                text=text,
                text_sha256=sha256(
                    text.encode()
                ).hexdigest(),
                document_sha256=digest,
                extraction_mode="plain",
            )

            matches = classify_financial_page(page)

            for candidate in matches:

                candidates.append(
                    asdict(candidate)
                )

                print(
                    "CANDIDATE:",
                    candidate.page_number,
                    candidate.statement_type,
                    candidate.accounting_basis,
                    file=sys.stderr,
                    flush=True,
                )

        except Exception as exc:

            unavailable.append(number)

            print(
                "PAGE UNAVAILABLE:",
                number,
                type(exc).__name__,
                file=sys.stderr,
                flush=True,
            )

        finally:

            if attempted % 20 == 0:

                print(
                    f"PROGRESS: {attempted}/"
                    f"{min(count, max_pages)}",
                    file=sys.stderr,
                    flush=True,
                )

    candidates.sort(
        key=lambda c: (
            c["statement_type"],
            c["accounting_basis"] != "consolidated",
            -c["score"],
            c["page_number"],
        )
    )

    print(json.dumps({
        "document_sha256": digest,
        "total_pdf_pages": count,
        "scanned_pages": attempted,
        "unavailable_pages": unavailable,
        "scan_complete": (
            attempted == count
            and not unavailable
        ),
        "candidates": candidates,
        "financial_metrics_verified": False,
        "authorized_for_valuation": False,
    }, allow_nan=False))


if __name__ == "__main__":
    main()
