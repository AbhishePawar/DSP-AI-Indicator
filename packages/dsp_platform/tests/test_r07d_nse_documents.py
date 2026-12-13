import pytest
from dataclasses import replace
from test_r07d_reviewed_documents import FakeFetcher
from dsp_platform.research_retrieval.reviewed_documents import (
    ReviewedDocumentError, acquire_reviewed_document, reviewed_exchange_sources,
)

SOURCES = reviewed_exchange_sources('TCS', 'NSE')


def marker_text(source):
    year, month, day = source.period_end.split('-')
    quarter = 'Fourth quarter' if source.kind == 'nse_annual_consolidated' else 'Second quarter'
    return ('Tata Consultancy Services Limited NSE Symbol TCS ISIN INE467B01029 '
            'Description of presentation currency INR '
            'Level of rounding used in financial results Lakhs '
            'Nature of report standalone or consolidated Consolidated '
            'Whether results are audited or unaudited for the quarter ended Audited '
            f'Reporting Quarter {quarter} Date of end of reporting period {day}-{month}-{year}')

@pytest.mark.parametrize('source', SOURCES)
def test_nse_candidate(source):
    meta, raw = acquire_reviewed_document(source, fetcher=FakeFetcher(source, text_content=marker_text(source)))
    assert meta['reported_currency_marker'] == 'INR'
    assert meta['reported_money_scale_marker'] == 'lakhs'
    assert meta['reported_basis_marker'] == 'consolidated'
    assert meta['financial_evidence_verified'] is False
    assert meta['authorized_for_valuation'] is False
    assert meta['authorized_for_customer_display'] is False
    assert meta['identity_status'] == 'review_required'

@pytest.mark.parametrize('old,new', [('INE467B01029','OTHER'), ('currency INR','currency USD'),
    ('results Lakhs','results Crores'), ('consolidated Consolidated','consolidated Standalone'),
    ('ended Audited','ended Unaudited'), ('31-03-2026','31-03-2025'), ('Fourth quarter','Second quarter')])
def test_nse_bad_marker(old,new):
    source = SOURCES[0]
    with pytest.raises(ReviewedDocumentError):
        acquire_reviewed_document(source, fetcher=FakeFetcher(source, text_content=marker_text(source).replace(old,new)))


def test_nse_unreviewed_url_rejected():
    source=SOURCES[0]
    fetcher=FakeFetcher(source)
    with pytest.raises(ReviewedDocumentError, match='SOURCE_NOT_REVIEWED'):
        acquire_reviewed_document(replace(source,url='https://nsearchives.nseindia.com/other.html'),fetcher=fetcher)
    assert fetcher.calls == []
