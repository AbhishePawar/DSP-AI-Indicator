from unittest.mock import Mock

import pytest

from dsp_platform import data_orchestrator as module


@pytest.fixture(autouse=True)
def reset_orchestrator():
    module.reset_data_orchestrator_for_tests()
    yield
    module.reset_data_orchestrator_for_tests()


@pytest.fixture
def fake_builder(monkeypatch):
    instances = []

    def build(request):
        orchestrator = Mock()

        identity = {
            "symbol": request.symbol,
            "exchange": request.exchange,
            "currency": request.currency,
        }

        orchestrator.health.return_value.to_dict.return_value = {
            "status": "ready"
        }

        orchestrator.get_bundle.return_value.to_public_dict.return_value = (
            identity.copy()
        )

        instances.append((identity, orchestrator))

        return orchestrator

    monkeypatch.setattr(module, "_build_orchestrator", build)

    return instances


def test_health_does_not_install_global_orchestrator(fake_builder):
    module.unified_data_health()

    assert module._ORCHESTRATOR is None
    assert len(fake_builder) == 1
    assert fake_builder[0][0]["symbol"] == "HEALTH"


def test_health_before_company_request(fake_builder):
    module.unified_data_health()

    result = module.get_unified_data_bundle(
        "INFY",
        exchange="NSE",
        currency="INR",
    )

    assert result == {
        "symbol": "INFY",
        "exchange": "NSE",
        "currency": "INR",
    }

    assert len(fake_builder) == 2


def test_sequential_company_requests_are_isolated(fake_builder):
    first = module.get_unified_data_bundle(
        "INFY",
        exchange="NSE",
        currency="INR",
    )

    second = module.get_unified_data_bundle(
        "HDFCBANK",
        exchange="NSE",
        currency="INR",
    )

    assert first["symbol"] == "INFY"
    assert second["symbol"] == "HDFCBANK"
    assert len(fake_builder) == 2
    assert module._ORCHESTRATOR is None


def test_exchange_requests_are_isolated(fake_builder):
    first = module.get_unified_data_bundle(
        "INFY",
        exchange="NSE",
        currency="INR",
    )

    second = module.get_unified_data_bundle(
        "INFY",
        exchange="BSE",
        currency="INR",
    )

    assert first["exchange"] == "NSE"
    assert second["exchange"] == "BSE"
    assert len(fake_builder) == 2


def test_currency_requests_are_isolated(fake_builder):
    first = module.get_unified_data_bundle(
        "TEST",
        exchange="NSE",
        currency="INR",
    )

    second = module.get_unified_data_bundle(
        "TEST",
        exchange="NASDAQ",
        currency="USD",
    )

    assert first["currency"] == "INR"
    assert second["currency"] == "USD"
    assert len(fake_builder) == 2


def test_repeated_health_checks_do_not_contaminate_requests(
    fake_builder,
):
    for symbol in ("INFY", "HDFCBANK", "TCS"):
        module.unified_data_health()

        result = module.get_unified_data_bundle(
            symbol,
            exchange="NSE",
            currency="INR",
        )

        assert result["symbol"] == symbol
        assert result["exchange"] == "NSE"
        assert result["currency"] == "INR"

    assert len(fake_builder) == 6
    assert module._ORCHESTRATOR is None


def test_explicit_test_injection_preserved(fake_builder):
    injected = Mock()

    injected.health.return_value.to_dict.return_value = {
        "status": "ready"
    }

    injected.get_bundle.return_value.to_public_dict.return_value = {
        "test_injection": True
    }

    module.reset_data_orchestrator_for_tests(injected)

    module.unified_data_health()

    result = module.get_unified_data_bundle(
        "INFY",
        exchange="NSE",
        currency="INR",
    )

    assert result == {"test_injection": True}
    assert module._ORCHESTRATOR is injected
    assert not fake_builder
