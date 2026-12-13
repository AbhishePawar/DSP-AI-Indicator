from hashlib import sha256
from types import SimpleNamespace

import json
import subprocess

import pytest

from dsp_platform.research_retrieval import (
    selective_pdf_extraction as module,
)

from dsp_platform.research_retrieval.pdf_extraction import (
    PdfExtractionError,
)


RAW = b"%PDF-test"

DIGEST = sha256(RAW).hexdigest()


def response(pages, count=629):

    return SimpleNamespace(
        returncode=0,
        stdout=json.dumps({
            "total_pdf_pages": count,
            "pages": pages,
        }).encode(),
    )


def test_large_document_selective_extraction(
    monkeypatch,
):

    monkeypatch.setattr(
        module.subprocess,
        "run",
        lambda *a, **k: response([
            {
                "page_number": 471,
                "text": "Balance sheet",
            },
            {
                "page_number": 472,
                "text": "Income statement",
            },
        ]),
    )

    result = module.extract_selected_pages(
        RAW,
        DIGEST,
        (471, 472),
    )

    assert result.total_pdf_pages == 629

    assert len(result.pages) == 2

    assert result.pages[0].page_number == 471

    assert result.pages[0].document_sha256 == DIGEST

    assert result.pages[0].text_sha256 == (
        sha256(b"Balance sheet").hexdigest()
    )

    assert result.authorized_for_valuation is False


def test_partial_page_extraction(monkeypatch):

    monkeypatch.setattr(
        module.subprocess,
        "run",
        lambda *a, **k: response([
            {
                "page_number": 1,
                "text": "Financial data",
            },
        ]),
    )

    result = module.extract_selected_pages(
        RAW, DIGEST, (1, 2)
    )

    assert result.unavailable_pages == (2,)


@pytest.mark.parametrize(
    "pages",
    [
        (),
        (0,),
        (-1,),
        (True,),
        (1, 1),
        (2001,),
        tuple(range(1, 42)),
        [1, 2],
    ],
)
def test_invalid_page_selection(pages):

    with pytest.raises(PdfExtractionError):

        module.extract_selected_pages(
            RAW, DIGEST, pages
        )


def test_invalid_pdf():

    with pytest.raises(PdfExtractionError):

        module.extract_selected_pages(
            b"invalid",
            DIGEST,
            (1,),
        )


def test_hash_mismatch():

    with pytest.raises(PdfExtractionError):

        module.extract_selected_pages(
            RAW, "0" * 64, (1,)
        )


def test_invalid_mode():

    with pytest.raises(PdfExtractionError):

        module.extract_selected_pages(
            RAW,
            DIGEST,
            (1,),
            mode="invalid",
        )


def test_worker_failure(monkeypatch):

    monkeypatch.setattr(
        module.subprocess,
        "run",
        lambda *a, **k: SimpleNamespace(
            returncode=1,
            stdout=b"",
        ),
    )

    with pytest.raises(PdfExtractionError):

        module.extract_selected_pages(
            RAW, DIGEST, (1,)
        )


def test_worker_timeout(monkeypatch):

    def timeout(*a, **k):

        raise subprocess.TimeoutExpired(
            "worker", 90
        )

    monkeypatch.setattr(
        module.subprocess,
        "run",
        timeout,
    )

    with pytest.raises(PdfExtractionError):

        module.extract_selected_pages(
            RAW, DIGEST, (1,)
        )


@pytest.mark.parametrize(
    "items",
    [
        [{"page_number": 2, "text": "Wrong page"}],
        [{"page_number": 1, "text": ""}],
        [{"page_number": 1, "text": 100}],
        [{"page_number": 1, "text": "x" * 150001}],
        [{"page_number": True, "text": "Wrong type"}],
    ],
)
def test_invalid_worker_output(
    monkeypatch,
    items,
):

    monkeypatch.setattr(
        module.subprocess,
        "run",
        lambda *a, **k: response(items),
    )

    with pytest.raises(PdfExtractionError):

        module.extract_selected_pages(
            RAW, DIGEST, (1,)
        )


def test_duplicate_worker_page(monkeypatch):

    items = [
        {"page_number": 1, "text": "First"},
        {"page_number": 1, "text": "Second"},
    ]

    monkeypatch.setattr(
        module.subprocess,
        "run",
        lambda *a, **k: response(items),
    )

    with pytest.raises(PdfExtractionError):

        module.extract_selected_pages(
            RAW, DIGEST, (1, 2)
        )


def test_invalid_document_page_count(monkeypatch):

    monkeypatch.setattr(
        module.subprocess,
        "run",
        lambda *a, **k: response(
            [], count=2001
        ),
    )

    with pytest.raises(PdfExtractionError):

        module.extract_selected_pages(
            RAW, DIGEST, (1,)
        )


def test_capacity_limit():

    assert module._SLOT.acquire(
        blocking=False
    )

    try:

        with pytest.raises(PdfExtractionError):

            module.extract_selected_pages(
                RAW, DIGEST, (1,)
            )

    finally:

        module._SLOT.release()
