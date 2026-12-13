"""R07A — provider cache identity and statement validation."""

from dataclasses import replace

import pytest

from contracts.domain.instrument import Instrument
from contracts.enums import AssetClass

from data_engine import (
    FinancialStatementService,
    InMemoryAuthenticatedStatementAdapter,
    InMemoryCache,
    InvalidProviderDataError,
    MarketQuoteService,
    InMemoryAuthenticatedQuoteAdapter,
    RetryPolicy,
    StatementQuery,
)

from data_engine.instrument_cache_identity import (
    instrument_cache_key,
)

from test_financial_statement import _seeded_bundle
from test_market_quote import _seeded_quote


def instrument(
    exchange="NSE",
    currency="INR",
    isin=None,
):
    return Instrument(
        symbol="INFY",
        exchange=exchange,
        currency=currency,
        asset_class=AssetClass.EQUITY,
        isin=isin,
    )


def key(value, *parameters, provider="vendor"):
    return instrument_cache_key(
        "financial_statement",
        provider,
        value,
        *parameters,
    )


def retry_once():
    return RetryPolicy(
        max_attempts=1,
        backoff_seconds=0,
    )


class ListingStatementAdapter(
    InMemoryAuthenticatedStatementAdapter
):
    def __init__(self):
        super().__init__(api_key="synthetic-test")
        self.calls = []

    def get_statements(self, query):
        requested = query.instrument
        self.calls.append(requested)

        bundle = _seeded_bundle("INFY")

        return replace(
            bundle,
            identity=replace(
                bundle.identity,
                symbol=requested.symbol,
                exchange=requested.exchange,
                isin=requested.isin,
            ),
        )


def test_distinct_exchange_keys():
    assert key(instrument("NSE")) != key(
        instrument("BSE")
    )


def test_distinct_currency_keys():
    assert key(instrument(currency="INR")) != key(
        instrument(currency="USD")
    )


def test_distinct_isin_keys():
    assert key(instrument(isin="TEST-1")) != key(
        instrument(isin="TEST-2")
    )


def test_distinct_provider_keys():
    assert key(
        instrument(),
        provider="provider-one",
    ) != key(
        instrument(),
        provider="provider-two",
    )


def test_query_parameters_are_isolated():
    assert key(
        instrument(), "annual", 8, False
    ) != key(
        instrument(), "annual", 8, True
    )


def test_normalized_identity_is_stable():
    assert key(instrument(" nse ")) == key(
        instrument("NSE")
    )


def test_missing_exchange_is_separate():
    assert key(instrument(None)) != key(
        instrument("NSE")
    )


def test_old_cache_namespace_is_not_reused():
    assert key(instrument()).startswith(
        "financial_statement:v2:"
    )


def test_statement_service_separates_exchanges():
    adapter = ListingStatementAdapter()

    service = FinancialStatementService(
        adapter,
        retry=retry_once(),
    )

    nse = service.get_statements(
        StatementQuery(instrument("NSE"))
    )

    bse = service.get_statements(
        StatementQuery(instrument("BSE"))
    )

    again = service.get_statements(
        StatementQuery(instrument("NSE"))
    )

    assert nse.identity.exchange == "NSE"
    assert bse.identity.exchange == "BSE"
    assert again.identity.exchange == "NSE"
    assert again.provenance.cache_hit is True
    assert len(adapter.calls) == 2
    assert service.metrics.cache_hits == 1


def test_reporting_currency_remains_distinct():
    adapter = ListingStatementAdapter()

    service = FinancialStatementService(
        adapter,
        retry=retry_once(),
    )

    result = service.get_statements(
        StatementQuery(
            instrument("NSE", "INR")
        )
    )

    assert result.reporting_currency == "USD"

    assert all(
        period.reporting_currency == "USD"
        for period in result.periods
    )


def test_statement_currency_context_separated():
    adapter = ListingStatementAdapter()

    service = FinancialStatementService(
        adapter,
        retry=retry_once(),
    )

    service.get_statements(
        StatementQuery(instrument(currency="INR"))
    )

    service.get_statements(
        StatementQuery(instrument(currency="USD"))
    )

    assert len(adapter.calls) == 2
    assert service.metrics.cache_hits == 0


def test_wrong_provider_statement_exchange_rejected():
    class WrongVenue(ListingStatementAdapter):
        def get_statements(self, query):
            bundle = super().get_statements(query)

            return replace(
                bundle,
                identity=replace(
                    bundle.identity,
                    exchange="BSE",
                ),
            )

    service = FinancialStatementService(
        WrongVenue(),
        retry=retry_once(),
    )

    with pytest.raises(
        InvalidProviderDataError,
        match="exchange mismatch",
    ):
        service.get_statements(
            StatementQuery(instrument("NSE"))
        )


def test_wrong_provider_statement_symbol_rejected():
    class WrongSymbol(ListingStatementAdapter):
        def get_statements(self, query):
            bundle = super().get_statements(query)

            return replace(
                bundle,
                identity=replace(
                    bundle.identity,
                    symbol="OTHER",
                ),
            )

    service = FinancialStatementService(
        WrongSymbol(),
        retry=retry_once(),
    )

    with pytest.raises(
        InvalidProviderDataError,
        match="symbol mismatch",
    ):
        service.get_statements(
            StatementQuery(instrument())
        )


def test_wrong_provider_statement_isin_rejected():
    class WrongIsin(ListingStatementAdapter):
        def get_statements(self, query):
            bundle = super().get_statements(query)

            return replace(
                bundle,
                identity=replace(
                    bundle.identity,
                    isin="OTHER",
                ),
            )

    service = FinancialStatementService(
        WrongIsin(),
        retry=retry_once(),
    )

    with pytest.raises(
        InvalidProviderDataError,
        match="ISIN mismatch",
    ):
        service.get_statements(
            StatementQuery(
                instrument(isin="TEST-1")
            )
        )


def test_poisoned_statement_cache_is_not_returned():
    cache = InMemoryCache()
    adapter = ListingStatementAdapter()

    requested = instrument("NSE")

    poisoned = _seeded_bundle("OTHER")

    cache_key = instrument_cache_key(
        "financial_statement",
        adapter.provider_id,
        requested,
        "all",
        8,
        True,
    )

    cache.set(
        cache_key,
        poisoned,
        ttl_seconds=300,
    )

    service = FinancialStatementService(
        adapter,
        cache=cache,
        retry=retry_once(),
    )

    result = service.get_statements(
        StatementQuery(requested)
    )

    assert result.identity.symbol == "INFY"
    assert result.identity.exchange == "NSE"
    assert service.metrics.cache_hits == 0
    assert len(adapter.calls) == 1


class ListingQuoteAdapter(
    InMemoryAuthenticatedQuoteAdapter
):
    def __init__(self):
        super().__init__(api_key="synthetic-test")
        self.calls = []

    def get_quote(self, requested):
        self.calls.append(requested)

        return replace(
            _seeded_quote(requested.symbol),
            exchange=requested.exchange,
            currency=requested.currency,
        )


def test_quote_cache_preserves_venue_and_currency():
    adapter = ListingQuoteAdapter()

    service = MarketQuoteService(
        adapter,
        retry=retry_once(),
    )

    nse = service.get_quote(instrument("NSE"))
    bse = service.get_quote(instrument("BSE"))
    usd = service.get_quote(
        instrument("NASDAQ", "USD")
    )

    again = service.get_quote(instrument("NSE"))

    assert nse.exchange == "NSE"
    assert bse.exchange == "BSE"
    assert usd.currency == "USD"
    assert again.exchange == "NSE"
    assert again.provenance.cache_hit is True
    assert len(adapter.calls) == 3


def test_quote_cache_separates_security_identifiers():
    adapter = ListingQuoteAdapter()

    service = MarketQuoteService(
        adapter,
        retry=retry_once(),
    )

    service.get_quote(
        instrument(isin="TEST-1")
    )

    service.get_quote(
        instrument(isin="TEST-2")
    )

    assert len(adapter.calls) == 2
    assert service.metrics.cache_hits == 0
