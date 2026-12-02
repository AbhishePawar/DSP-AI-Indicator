import gzip
import hashlib
import json

import pytest

from dsp_platform.reference_snapshot import (
    ReferenceSnapshotError,
    load_verified_reference_snapshot,
)


@pytest.fixture
def snapshot(tmp_path):

    source = tmp_path / "staging"
    source.mkdir()

    for exchange in ("NSE", "BSE"):

        record = {
            "segment": exchange + "_EQ",
            "exchange": exchange,
            "instrument_key": (
                exchange + "_EQ|INE009A01021"
            ),
            "isin": "INE009A01021",
            "trading_symbol": "INFY",
            "name": "Infosys Limited",
            "instrument_type": (
                "EQ" if exchange == "NSE" else "A"
            ),
            "exchange_token": "500209",
        }

        with gzip.open(
            source / f"{exchange}.json.gz",
            "wt",
            encoding="utf-8",
        ) as stream:

            json.dump([record], stream)

    (source / "NAVAll.txt").write_text(
        "Scheme Code;"
        "ISIN Div Payout/ ISIN Growth;"
        "ISIN Div Reinvestment;"
        "Scheme Name;Plan;Option;"
        "Net Asset Value;Date\n"
        "123456;INF204KB14I2;;"
        "Synthetic Test Fund;"
        "Direct;Growth;100.00;26-Nov-2026\n",
        encoding="utf-8",
    )

    inventory = {}

    for path in source.iterdir():

        raw = path.read_bytes()

        inventory[path.name] = {
            "bytes": len(raw),
            "sha256": hashlib.sha256(raw).hexdigest(),
        }

    snapshot_id = hashlib.sha256(
        json.dumps(
            inventory,
            sort_keys=True,
            separators=(",", ":"),
        ).encode()
    ).hexdigest()

    manifest = {
        "schema_version": 1,
        "snapshot_id": snapshot_id,
        "record_count": 3,
        "exchange_counts": {
            "NSE": 1,
            "BSE": 1,
            "AMFI": 1,
        },
        "category_counts": {
            "equity_candidate": 1,
            "listed_unclassified": 1,
            "fund": 1,
        },
        "files": inventory,
        "source_provenance": {
            "NSE.json.gz": "upstox_reference_master",
            "BSE.json.gz": "upstox_reference_master",
            "NAVAll.txt": "amfi_nav_report",
        },
        "evidence_class": "reference_candidate",
        "current_listing_verified": False,
        "independently_verified": False,
        "commercial_usage_approved": False,
        "authorized_for_valuation": False,
        "runtime_activation": False,
    }

    (source / "manifest.json").write_text(
        json.dumps(manifest)
    )

    destination = tmp_path / snapshot_id

    source.rename(destination)

    return destination, snapshot_id


def load(snapshot):

    return load_verified_reference_snapshot(
        snapshot[0],
        expected_snapshot_id=snapshot[1],
    )


def change_manifest(snapshot, **changes):

    path = snapshot[0] / "manifest.json"

    manifest = json.loads(path.read_text())

    manifest.update(changes)

    path.write_text(json.dumps(manifest))


def test_valid_snapshot_loads(snapshot):

    catalog = load(snapshot)

    assert len(catalog.records) == 3

    rows = catalog.resolve("INFY", exchange="NSE")

    assert len(rows) == 1
    assert rows[0].isins == ("INE009A01021",)


def test_wrong_expected_id_rejected(snapshot):

    with pytest.raises(ReferenceSnapshotError):

        load_verified_reference_snapshot(
            snapshot[0],
            expected_snapshot_id="0" * 64,
        )


@pytest.mark.parametrize(
    "filename",
    ["NSE.json.gz", "BSE.json.gz", "NAVAll.txt"],
)
def test_tampered_file_rejected(snapshot, filename):

    with (snapshot[0] / filename).open("ab") as stream:
        stream.write(b"tampered")

    with pytest.raises(
        ReferenceSnapshotError,
        match="fingerprint mismatch",
    ):
        load(snapshot)


@pytest.mark.parametrize(
    "filename",
    [
        "NSE.json.gz",
        "BSE.json.gz",
        "NAVAll.txt",
        "manifest.json",
    ],
)
def test_missing_file_rejected(snapshot, filename):

    (snapshot[0] / filename).unlink()

    with pytest.raises(ReferenceSnapshotError):
        load(snapshot)


@pytest.mark.parametrize(
    "flag",
    [
        "current_listing_verified",
        "independently_verified",
        "commercial_usage_approved",
        "authorized_for_valuation",
        "runtime_activation",
    ],
)
def test_authority_promotion_rejected(snapshot, flag):

    change_manifest(snapshot, **{flag: True})

    with pytest.raises(
        ReferenceSnapshotError,
        match="authority flag",
    ):
        load(snapshot)


def test_record_count_mismatch(snapshot):

    change_manifest(snapshot, record_count=100)

    with pytest.raises(
        ReferenceSnapshotError,
        match="record count mismatch",
    ):
        load(snapshot)


def test_exchange_count_mismatch(snapshot):

    change_manifest(
        snapshot,
        exchange_counts={"NSE": 3},
    )

    with pytest.raises(
        ReferenceSnapshotError,
        match="exchange_counts mismatch",
    ):
        load(snapshot)


def test_category_count_mismatch(snapshot):

    change_manifest(
        snapshot,
        category_counts={"fund": 3},
    )

    with pytest.raises(
        ReferenceSnapshotError,
        match="category_counts mismatch",
    ):
        load(snapshot)


def test_symlink_rejected(snapshot, tmp_path):

    path = snapshot[0] / "NAVAll.txt"

    external = tmp_path / "outside.txt"

    path.rename(external)
    path.symlink_to(external)

    with pytest.raises(ReferenceSnapshotError):
        load(snapshot)


def test_invalid_manifest_json(snapshot):

    (snapshot[0] / "manifest.json").write_text(
        "invalid-json"
    )

    with pytest.raises(ReferenceSnapshotError):
        load(snapshot)


def test_unexpected_file_rejected(snapshot):

    (snapshot[0] / "unexpected.txt").write_text(
        "unexpected"
    )

    with pytest.raises(ReferenceSnapshotError):
        load(snapshot)


def test_invalid_schema_rejected(snapshot):

    change_manifest(snapshot, schema_version=2)

    with pytest.raises(
        ReferenceSnapshotError,
        match="Unsupported snapshot schema",
    ):
        load(snapshot)


def test_unapproved_provenance_rejected(snapshot):

    change_manifest(
        snapshot,
        source_provenance={"source": "unapproved"},
    )

    with pytest.raises(
        ReferenceSnapshotError,
        match="provenance mismatch",
    ):
        load(snapshot)


def test_inventory_digest_tampering_rejected(snapshot):

    path = snapshot[0] / "manifest.json"

    manifest = json.loads(path.read_text())

    manifest["files"]["NAVAll.txt"]["sha256"] = "0" * 64

    path.write_text(json.dumps(manifest))

    with pytest.raises(
        ReferenceSnapshotError,
        match="inventory digest mismatch",
    ):
        load(snapshot)


def test_duplicate_manifest_key_rejected(snapshot):

    path = snapshot[0] / "manifest.json"

    original = path.read_text()

    path.write_text(
        '{"schema_version": 1,' + original[1:]
    )

    with pytest.raises(
        ReferenceSnapshotError,
        match="Duplicate manifest key",
    ):
        load(snapshot)


def test_snapshot_directory_symlink_rejected(
    snapshot, tmp_path
):

    directory, snapshot_id = snapshot

    moved = tmp_path / "moved"

    directory.rename(moved)

    directory.symlink_to(
        moved,
        target_is_directory=True,
    )

    with pytest.raises(ReferenceSnapshotError):
        load(snapshot)


@pytest.fixture
def runtime_snapshot(snapshot, monkeypatch):

    import dsp_platform.asset_resolution as module

    directory, snapshot_id = snapshot

    monkeypatch.setenv("DSP_ENVIRONMENT", "test")
    monkeypatch.setenv(
        "DSP_CANONICAL_IDENTITY_MODE",
        "research_only",
    )
    monkeypatch.setenv(
        "DSP_REFERENCE_SNAPSHOT_ROOT",
        str(directory.parent),
    )
    monkeypatch.setenv(
        "DSP_REFERENCE_SNAPSHOT_ID",
        snapshot_id,
    )

    monkeypatch.setattr(
        module, "_CONFIGURED_RESOLVER", None
    )
    monkeypatch.setattr(
        module, "_CONFIGURED_RESOLVER_KEY", None
    )

    return module, directory, snapshot_id


def test_global_resolver_uses_verified_catalog(
    runtime_snapshot,
):

    module, _, _ = runtime_snapshot

    identity = module.resolve_asset(
        "INFY",
        preferred_exchange="NSE",
        currency="INR",
    )

    assert identity is not None
    assert identity.isin == "INE009A01021"
    assert identity.reference_category == "equity_candidate"
    assert not identity.identity_verified
    assert not identity.allows_equity_valuation


def test_configured_resolver_is_cached(runtime_snapshot):

    module, _, _ = runtime_snapshot

    first = module.get_asset_resolver()

    second = module.get_asset_resolver()

    assert first is second


def test_unknown_symbol_no_legacy_fallback(
    runtime_snapshot,
):

    module, _, _ = runtime_snapshot

    assert module.resolve_asset(
        "UNKNOWNXYZ",
        preferred_exchange="NSE",
        currency="INR",
    ) is None


def test_unavailable_snapshot_fails_closed(
    runtime_snapshot, monkeypatch,
):

    module, _, _ = runtime_snapshot

    monkeypatch.setenv(
        "DSP_REFERENCE_SNAPSHOT_ID",
        "0" * 64,
    )

    with pytest.raises(ReferenceSnapshotError):
        module.get_asset_resolver()


def test_corrupted_snapshot_fails_closed(
    runtime_snapshot,
):

    module, directory, _ = runtime_snapshot

    with (directory / "NAVAll.txt").open("ab") as stream:
        stream.write(b"tampered")

    with pytest.raises(
        ReferenceSnapshotError,
        match="fingerprint mismatch",
    ):
        module.get_asset_resolver()


@pytest.mark.parametrize(
    "missing",
    [
        "DSP_REFERENCE_SNAPSHOT_ROOT",
        "DSP_REFERENCE_SNAPSHOT_ID",
    ],
)
def test_partial_configuration_rejected(
    runtime_snapshot, monkeypatch, missing,
):

    module, _, _ = runtime_snapshot

    monkeypatch.delenv(missing)

    with pytest.raises(
        ReferenceSnapshotError,
        match="Incomplete",
    ):
        module.get_asset_resolver()


def test_snapshot_cannot_activate_in_legacy_mode(
    runtime_snapshot, monkeypatch,
):

    module, _, _ = runtime_snapshot

    monkeypatch.setenv(
        "DSP_CANONICAL_IDENTITY_MODE",
        "legacy",
    )

    with pytest.raises(
        ReferenceSnapshotError,
        match="research-only",
    ):
        module.get_asset_resolver()


@pytest.mark.parametrize(
    "environment",
    ["production", "Production", "", "unknown"],
)
def test_snapshot_pilot_environment_restriction(
    runtime_snapshot, monkeypatch, environment,
):

    module, _, _ = runtime_snapshot

    monkeypatch.setenv(
        "DSP_ENVIRONMENT",
        environment,
    )

    with pytest.raises(
        ReferenceSnapshotError,
        match="environment prohibited",
    ):
        module.get_asset_resolver()


def test_failed_new_snapshot_does_not_reuse_cached_catalog(
    runtime_snapshot, monkeypatch,
):

    module, _, _ = runtime_snapshot

    first = module.get_asset_resolver()

    assert first is not None

    monkeypatch.setenv(
        "DSP_REFERENCE_SNAPSHOT_ID",
        "0" * 64,
    )

    with pytest.raises(ReferenceSnapshotError):
        module.get_asset_resolver()


def test_unconfigured_resolver_preserves_legacy_behavior(
    runtime_snapshot, monkeypatch,
):

    module, _, _ = runtime_snapshot

    monkeypatch.delenv("DSP_REFERENCE_SNAPSHOT_ROOT")
    monkeypatch.delenv("DSP_REFERENCE_SNAPSHOT_ID")

    assert (
        module.get_asset_resolver()
        is module._GLOBAL_RESOLVER
    )
