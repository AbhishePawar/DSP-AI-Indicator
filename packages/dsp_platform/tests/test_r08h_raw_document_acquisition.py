
from dataclasses import replace
from hashlib import sha256

import pytest

from dsp_platform.research_retrieval.url_safety import (
    DefaultSafeHttpFetcher,
    UrlSafetyPolicy,
    UrlSafetyError,
)

from dsp_platform.research_retrieval import pdf_extraction


URL = "https://example.com/financial-report.pdf"


class MockFetcher(DefaultSafeHttpFetcher):

    def __init__(
        self,
        body=b"%PDF-test",
        status=200,
        content_type="application/pdf",
    ):

        super().__init__(
            policy=UrlSafetyPolicy(
                max_redirects=0,
                max_body_bytes=100000,
            )
        )

        self.body = body
        self.status = status
        self.content_type = content_type
        self.calls = 0

    def _validate_and_resolve_destination(
        self,
        url,
    ):

        return "example.com", "93.184.216.34"

    def _execute_request(self, **kwargs):

        self.calls += 1

        return (
            self.status,
            {
                "content-type":
                    self.content_type,
            },
            self.body,
        )


def test_raw_acquisition_does_not_parse(
    monkeypatch,
):

    def forbidden(raw):

        pytest.fail(
            "Raw acquisition must not parse PDF"
        )

    monkeypatch.setattr(
        pdf_extraction,
        "extract_pdf_text",
        forbidden,
    )

    fetcher = MockFetcher()

    document, raw = fetcher.fetch_raw(URL)

    assert raw == b"%PDF-test"

    assert document.text_content == ""

    assert document.status_code == 200

    assert document.content_hash == (
        sha256(raw).hexdigest()
    )

    assert document.final_url == URL

    assert fetcher.calls == 1


def test_parse_retained_pdf(
    monkeypatch,
):

    monkeypatch.setattr(
        pdf_extraction,
        "extract_pdf_text",
        lambda raw: "Financial statement",
    )

    fetcher = MockFetcher()

    document, raw = fetcher.fetch_raw(URL)

    result = fetcher.parse_raw(
        document, raw
    )

    assert result.text_content == (
        "Financial statement"
    )

    assert result.content_hash == (
        document.content_hash
    )

    assert fetcher.calls == 1


def test_parser_failure_preserves_raw_bytes(
    monkeypatch,
):

    def failure(raw):

        raise pdf_extraction.PdfExtractionError(
            "PDF page limit exceeded"
        )

    monkeypatch.setattr(
        pdf_extraction,
        "extract_pdf_text",
        failure,
    )

    fetcher = MockFetcher()

    document, raw = fetcher.fetch_raw(URL)

    with pytest.raises(UrlSafetyError):

        fetcher.parse_raw(document, raw)

    assert raw == b"%PDF-test"

    assert sha256(raw).hexdigest() == (
        document.content_hash
    )


def test_reject_tampered_bytes():

    fetcher = MockFetcher()

    document, raw = fetcher.fetch_raw(URL)

    with pytest.raises(UrlSafetyError):

        fetcher.parse_raw(
            document,
            raw + b"tampered",
        )


def test_reject_tampered_hash():

    fetcher = MockFetcher()

    document, raw = fetcher.fetch_raw(URL)

    document = replace(
        document,
        content_hash="0" * 64,
    )

    with pytest.raises(UrlSafetyError):

        fetcher.parse_raw(
            document,
            raw,
        )


def test_reject_tampered_http_status():

    fetcher = MockFetcher()

    document, raw = fetcher.fetch_raw(URL)

    document = replace(
        document,
        status_code=403,
    )

    with pytest.raises(UrlSafetyError):

        fetcher.parse_raw(
            document,
            raw,
        )


@pytest.mark.parametrize(
    "status",
    [301, 302, 403, 404, 429, 500],
)
def test_raw_http_failure(status):

    fetcher = MockFetcher(
        status=status
    )

    with pytest.raises(UrlSafetyError):

        fetcher.fetch_raw(URL)


def test_unsupported_content_type():

    fetcher = MockFetcher(
        content_type="application/zip"
    )

    with pytest.raises(UrlSafetyError):

        fetcher.fetch_raw(URL)


def test_existing_fetch_interface(
    monkeypatch,
):

    monkeypatch.setattr(
        pdf_extraction,
        "extract_pdf_text",
        lambda raw: "Extracted report",
    )

    fetcher = MockFetcher()

    document = fetcher.fetch(URL)

    assert document.text_content == (
        "Extracted report"
    )


def test_existing_fetch_with_raw(
    monkeypatch,
):

    monkeypatch.setattr(
        pdf_extraction,
        "extract_pdf_text",
        lambda raw: "Extracted report",
    )

    fetcher = MockFetcher()

    document, raw = (
        fetcher.fetch_with_raw(URL)
    )

    assert raw == b"%PDF-test"

    assert document.text_content == (
        "Extracted report"
    )


def test_structured_json_retrieval():

    fetcher = MockFetcher(
        body=b'{"revenue": 100}',
        content_type="application/json",
    )

    document, raw = fetcher.fetch_raw(
        "https://example.com/results.json"
    )

    assert document.text_content == ""

    result = fetcher.parse_raw(
        document,
        raw,
    )

    assert result.text_content == (
        '{"revenue": 100}'
    )


def test_plain_text_retrieval():

    fetcher = MockFetcher(
        body=b"Financial data",
        content_type="text/plain",
    )

    document, raw = fetcher.fetch_raw(
        "https://example.com/results.txt"
    )

    result = fetcher.parse_raw(
        document,
        raw,
    )

    assert result.text_content == (
        "Financial data"
    )


def test_retained_size_limit():

    fetcher = MockFetcher()

    document, _ = fetcher.fetch_raw(URL)

    raw = b"x" * 100001

    document = replace(
        document,
        content_hash=sha256(raw).hexdigest(),
    )

    with pytest.raises(UrlSafetyError):

        fetcher.parse_raw(
            document,
            raw,
        )

