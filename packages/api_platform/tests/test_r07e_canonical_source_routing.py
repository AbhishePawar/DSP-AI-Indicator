import pytest

from api_platform.api import automatic_document_retrieval as auto


def discover(*urls):
    return {
        "documents": [
            {"url": url}
            for url in urls
        ]
    }


def test_reviewed_amfi_route(monkeypatch):

    monkeypatch.delenv(
        "DSP_UNIVERSAL_SOURCE_ROUTES",
        raising=False,
    )

    targets = auto._universal_targets(
        discover(
            "https://portal.amfiindia.com/spages/NAVAll.txt"
        )
    )

    assert len(targets) == 1
    assert targets[0].source_id == "AMFI"
    assert targets[0].capability == "fund_nav"


@pytest.mark.parametrize("url", [
    "https://nsearchives.nseindia.com/report.pdf",
    "https://www.bseindia.com/report.pdf",
    "https://www.screener.in/company/TCS/",
    "https://example.com/report.pdf",
    "https://127.0.0.1/report.pdf",
    "http://portal.amfiindia.com/spages/NAVAll.txt",
    "https://portal.amfiindia.com.evil.invalid/spages/NAVAll.txt",
    "https://portal.amfiindia.com/spages/NAVAll.txt?token=x",
    "https://portal.amfiindia.com/spages/NAVAll.txt#page=1",
])
def test_unreviewed_or_unsafe_routes(url):

    assert auto._canonical_registry_targets(
        discover(url)
    ) == ()


def test_sec_specialized_route_preserved():

    targets = auto._canonical_registry_targets(
        discover(
            "https://data.sec.gov/api/xbrl/companyfacts/CIK0001067491.json"
        )
    )

    assert targets == ()


def test_macro_data_not_security_document():

    targets = auto._canonical_registry_targets(
        discover(
            "https://api.worldbank.org/v2/country/IND/indicator/NY.GDP.MKTP.CD"
        )
    )

    assert targets == ()


def test_duplicate_reviewed_url():

    url = (
        "https://portal.amfiindia.com/spages/NAVAll.txt"
    )

    assert len(
        auto._canonical_registry_targets(
            discover(url, url)
        )
    ) == 1


def test_malformed_discovery():

    assert auto._canonical_registry_targets(None) == ()
    assert auto._canonical_registry_targets([]) == ()
    assert auto._canonical_registry_targets(
        {"documents": "invalid"}
    ) == ()
