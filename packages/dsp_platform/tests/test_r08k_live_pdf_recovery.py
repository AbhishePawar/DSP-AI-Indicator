from dataclasses import replace
from datetime import date
from hashlib import sha256
from types import SimpleNamespace

import pytest

from dsp_platform.research_retrieval.multi_document_research import (
    ResearchIdentity,
)

from dsp_platform.research_retrieval.live_pdf_recovery import (
    ReviewedPdfRoute,
    acquire_reviewed_pdf,
)


IDENTITY = ResearchIdentity(
    symbol="INFY",
    exchange="NSE",
    isin="INE009A01021",
    currency="INR",
    asset_class="equity",
    accounting_basis="consolidated",
    period_end=date(2026, 3, 31),
)

URL = "https://example.com/annual.pdf"

RAW = b"%PDF-1.7 synthetic acquisition fixture"

DIGEST = sha256(RAW).hexdigest()

ROUTE = ReviewedPdfRoute(
    identity=IDENTITY,
    url=URL,
    review_reference="Synthetic test review",
)


class Fetcher:

    def __init__(self, **changes):

        self.calls = 0
        self.changes = changes

    def fetch_raw(self, url):

        self.calls += 1

        fields = {
            "status_code": 200,
            "url": url,
            "final_url": url,
            "redirect_chain": (),
            "content_type": "application/pdf",
            "content_hash": DIGEST,
        }

        fields.update(self.changes)

        return SimpleNamespace(**fields), RAW


def acquire(tmp_path, fetcher, **options):

    tmp_path.chmod(0o700)

    return acquire_reviewed_pdf(
        options.pop("route", ROUTE),
        IDENTITY,
        tmp_path,
        fetcher=fetcher,
        access_policy=options.pop(
            "access_policy",
            lambda route: True,
        ),
        **options,
    )


def test_acquire_and_retain(tmp_path):

    result = acquire(tmp_path, Fetcher())

    assert result.document_sha256 == DIGEST

    assert (
        tmp_path / f"{DIGEST}.pdf"
    ).read_bytes() == RAW

    assert result.discovery is None

    assert list(tmp_path.glob("*.json"))


def test_denied_source_never_fetched(tmp_path):

    fetcher = Fetcher()

    with pytest.raises(PermissionError):

        acquire(
            tmp_path,
            fetcher,
            access_policy=lambda route: False,
        )

    assert fetcher.calls == 0


@pytest.mark.parametrize(
    "url",
    [
        "http://example.com/report.pdf",
        "https://user@example.com/report.pdf",
        "https://example.com/report.pdf#page=1",
        "https://example.com/report.pdf?x=1",
        "https://example.com:8080/report.pdf",
        "https://example.com/report.html",
    ],
)
def test_invalid_urls(tmp_path, url):

    fetcher = Fetcher()

    with pytest.raises(ValueError):

        acquire(
            tmp_path,
            fetcher,
            route=replace(ROUTE, url=url),
        )

    assert fetcher.calls == 0


@pytest.mark.parametrize(
    "changes",
    [
        {"status_code": 403},
        {"content_type": "text/html"},
        {"content_hash": "a" * 64},
        {"redirect_chain": ("https://other.example",)},
        {"final_url": "https://other.example/report.pdf"},
    ],
)
def test_invalid_response(tmp_path, changes):

    with pytest.raises(ValueError):

        acquire(tmp_path, Fetcher(**changes))

    assert not list(tmp_path.glob("*.pdf"))


def test_wrong_identity(tmp_path):

    fetcher = Fetcher()

    with pytest.raises(ValueError):

        acquire(
            tmp_path,
            fetcher,
            route=replace(
                ROUTE,
                identity=replace(
                    IDENTITY,
                    symbol="OTHER",
                ),
            ),
        )

    assert fetcher.calls == 0


def test_existing_document_integrity(tmp_path):

    acquire(tmp_path, Fetcher())

    destination = tmp_path / f"{DIGEST}.pdf"

    destination.write_bytes(b"modified")

    with pytest.raises(ValueError):

        acquire(tmp_path, Fetcher())


def test_default_fetcher_constructor(
    tmp_path, monkeypatch
):

    from dsp_platform.research_retrieval.url_safety import (
        DefaultSafeHttpFetcher,
    )

    calls = []

    def fake_fetch_raw(self, url):

        calls.append(url)

        return Fetcher().fetch_raw(url)

    monkeypatch.setattr(
        DefaultSafeHttpFetcher,
        "fetch_raw",
        fake_fetch_raw,
    )

    result = acquire(
        tmp_path,
        None,
    )

    assert result.document_sha256 == DIGEST
    assert calls == [URL]
