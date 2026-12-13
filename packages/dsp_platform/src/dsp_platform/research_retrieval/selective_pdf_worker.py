"""Resource-bounded selective PDF parsing subprocess."""

import io
import json
import resource
import signal
import sys


def main():

    resource.setrlimit(
        resource.RLIMIT_AS,
        (
            640 * 1024 * 1024,
            640 * 1024 * 1024,
        ),
    )

    resource.setrlimit(
        resource.RLIMIT_CPU,
        (60, 65),
    )

    resource.setrlimit(
        resource.RLIMIT_CORE,
        (0, 0),
    )

    signal.alarm(80)

    from pypdf import PdfReader

    if len(sys.argv) != 3:

        raise ValueError("Invalid worker arguments")

    selected = json.loads(sys.argv[1])

    mode = sys.argv[2]

    if (
        not isinstance(selected, list)
        or not 1 <= len(selected) <= 40
        or any(
            type(p) is not int
            or not 1 <= p <= 2000
            for p in selected
        )
        or len(set(selected)) != len(selected)
        or mode not in ("plain", "layout")
    ):

        raise ValueError("Invalid extraction request")

    raw = sys.stdin.buffer.read(20_000_001)

    if (
        not 0 < len(raw) <= 20_000_000
        or not raw.startswith(b"%PDF-")
    ):

        raise ValueError("Invalid PDF input")

    reader = PdfReader(
        io.BytesIO(raw),
        strict=True,
    )

    if reader.is_encrypted:

        raise ValueError("Encrypted PDF")

    count = len(reader.pages)

    if not 1 <= count <= 2000:

        raise ValueError("PDF page limit exceeded")

    output = []

    total = 0

    for number in selected:

        if number > count:

            continue

        try:

            page = reader.pages[number - 1]

            if mode == "layout":

                text = page.extract_text(
                    extraction_mode="layout"
                ) or ""

            else:

                text = page.extract_text() or ""

        except Exception:

            continue

        if (
            not text.strip()
            or len(text) > 150000
        ):

            continue

        if total + len(text) > 2_000_000:

            break

        total += len(text)

        output.append({
            "page_number": number,
            "text": text,
        })

    sys.stdout.write(
        json.dumps(
            {
                "total_pdf_pages": count,
                "pages": output,
            },
            ensure_ascii=True,
            allow_nan=False,
        )
    )


if __name__ == "__main__":

    main()
