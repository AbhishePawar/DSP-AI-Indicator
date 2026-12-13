from dataclasses import replace

import pytest

from test_r08f_financial_reconciliation import (
    REQ,
    REV,
    PAT,
    evidence,
)

from dsp_platform.research_retrieval.financial_recovery import (
    recover,
)

from dsp_platform.research_retrieval.models import (
    EvidenceStatus,
)


class Provider:

    def __init__(
        self, name, batch=(), fail=False
    ):
        self.provider_id = name
        self.batch = batch
        self.fail = fail
        self.calls = []

    def recover(self, request, requirements):

        self.calls.append(requirements)

        if self.fail:
            raise RuntimeError("synthetic failure")

        return self.batch


def test_only_missing_metrics_requested():

    p = Provider(
        "source-b",
        (evidence("net_profit", 200, "b"),),
    )

    out = recover(
        REQ,
        (REV, PAT),
        (evidence(),),
        (p,),
        allow_recovery=True,
    )

    assert p.calls == [(PAT,)]
    assert not out.reconciliation.missing_metrics
    assert not out.authorized_for_valuation


def test_stop_when_complete():

    a = Provider(
        "a",
        (evidence("net_profit", 200, "b"),),
    )

    b = Provider("b")

    out = recover(
        REQ, (REV, PAT),
        (evidence(),),
        (a, b),
        allow_recovery=True,
    )

    assert len(a.calls) == 1
    assert not b.calls
    assert not out.reconciliation.missing_metrics


def test_no_calls_when_complete():

    p = Provider("a")

    recover(
        REQ, (REV,),
        (evidence(),),
        (p,),
        allow_recovery=True,
    )

    assert not p.calls


def test_permission_required():

    p = Provider("a")

    out = recover(
        REQ, (REV,), (), (p,)
    )

    assert not p.calls
    assert out.reconciliation.missing_metrics == (
        "revenue",
    )


def test_provider_failure_isolated():

    a = Provider("a", fail=True)

    b = Provider("b", (evidence(),))

    out = recover(
        REQ, (REV,), (),
        (a, b),
        allow_recovery=True,
    )

    assert out.attempts[0] == (
        "a", "unavailable",
    )

    assert not out.reconciliation.missing_metrics


def test_call_budget():

    a = Provider("a")
    b = Provider("b")

    recover(
        REQ, (REV,), (),
        (a, b),
        allow_recovery=True,
        max_calls=1,
    )

    assert len(a.calls) == 1
    assert not b.calls


def test_unverified_evidence_remains_missing():

    item = evidence()

    item = replace(
        item,
        record=replace(
            item.record,
            status=EvidenceStatus.UNVERIFIED,
        ),
    )

    p = Provider("a", (item,))

    out = recover(
        REQ, (REV,), (),
        (p,),
        allow_recovery=True,
    )

    assert out.reconciliation.missing_metrics == (
        "revenue",
    )


def test_wrong_instrument_rejected():

    item = replace(
        evidence(),
        request=replace(
            REQ,
            symbol="OTHER",
        ),
    )

    p = Provider("a", (item,))

    out = recover(
        REQ, (REV,), (),
        (p,),
        allow_recovery=True,
    )

    assert not out.evidence
    assert out.reconciliation.missing_metrics


def test_conflict_not_silently_overridden():

    initial = (
        evidence(value=1200),
        evidence(value=1300, name="b"),
    )

    p = Provider(
        "c",
        (evidence(value=1200, name="c"),),
    )

    out = recover(
        REQ, (REV,),
        initial, (p,),
        allow_recovery=True,
    )

    assert p.calls == [(REV,)]

    assert out.reconciliation.conflicting_metrics == (
        "revenue",
    )

    assert out.reconciliation.metrics[0].value is None


def test_non_target_metrics_ignored():

    p = Provider(
        "a",
        (evidence(),),
    )

    out = recover(
        REQ, (PAT,), (),
        (p,),
        allow_recovery=True,
    )

    assert not out.evidence


def test_invalid_provider_response():

    p = Provider("a", ["invalid"])

    out = recover(
        REQ, (REV,), (),
        (p,),
        allow_recovery=True,
    )

    assert out.attempts == (
        ("a", "unavailable"),
    )


@pytest.mark.parametrize(
    "budget",
    [0, -1, 9, True],
)
def test_invalid_budget(budget):

    with pytest.raises(ValueError):

        recover(
            REQ, (REV,), (), (),
            max_calls=budget,
        )
