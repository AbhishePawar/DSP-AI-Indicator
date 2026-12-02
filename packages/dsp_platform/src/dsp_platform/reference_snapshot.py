"""Integrity-checked offline reference catalog loading.

Reference integrity does not establish independent
security identity or commercial valuation eligibility.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import stat
import tempfile

from collections import Counter
from pathlib import Path

from data_engine.reference_catalog import ReferenceCatalog


class ReferenceSnapshotError(ValueError):
    """Configured reference snapshot is unavailable or invalid."""


FILES = frozenset({
    "NSE.json.gz",
    "BSE.json.gz",
    "NAVAll.txt",
})

MAX_FILE_BYTES = 64_000_000
MAX_MANIFEST_BYTES = 65_536

FALSE_FLAGS = (
    "current_listing_verified",
    "independently_verified",
    "commercial_usage_approved",
    "authorized_for_valuation",
    "runtime_activation",
)

EXPECTED_PROVENANCE = {
    "NSE.json.gz": "upstox_reference_master",
    "BSE.json.gz": "upstox_reference_master",
    "NAVAll.txt": "amfi_nav_report",
}


def _require(condition, message):
    if not condition:
        raise ReferenceSnapshotError(message)


def _valid_digest(value):
    return (
        isinstance(value, str)
        and re.fullmatch(r"[a-f0-9]{64}", value)
        is not None
    )


def _unique_object(pairs):
    result = {}

    for key, value in pairs:
        _require(
            key not in result,
            "Duplicate manifest key",
        )
        result[key] = value

    return result


def _read_regular_file(path, limit):

    _require(
        path.is_file() and not path.is_symlink(),
        f"Invalid snapshot file: {path.name}",
    )

    fd = os.open(
        path,
        os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK,
    )

    with os.fdopen(fd, "rb") as stream:

        info = os.fstat(stream.fileno())

        _require(
            stat.S_ISREG(info.st_mode),
            "Snapshot object is not a regular file",
        )

        _require(
            0 < info.st_size <= limit,
            f"Invalid snapshot file size: {path.name}",
        )

        raw = stream.read(limit + 1)

        _require(
            len(raw) == info.st_size
            and len(raw) <= limit,
            "Snapshot file changed during reading",
        )

    return raw


def _load_snapshot(root, expected_snapshot_id):

    _require(
        _valid_digest(expected_snapshot_id),
        "Invalid expected snapshot ID",
    )

    _require(
        root.is_dir() and not root.is_symlink(),
        "Reference snapshot directory unavailable",
    )

    _require(
        root.name == expected_snapshot_id,
        "Reference snapshot directory ID mismatch",
    )

    _require(
        {path.name for path in root.iterdir()}
        == FILES | {"manifest.json"},
        "Unexpected snapshot inventory",
    )

    manifest = json.loads(
        _read_regular_file(
            root / "manifest.json",
            MAX_MANIFEST_BYTES,
        ),
        object_pairs_hook=_unique_object,
    )

    _require(
        isinstance(manifest, dict),
        "Invalid snapshot manifest structure",
    )

    _require(
        type(manifest.get("schema_version")) is int
        and manifest["schema_version"] == 1,
        "Unsupported snapshot schema",
    )

    _require(
        manifest.get("snapshot_id")
        == expected_snapshot_id,
        "Snapshot manifest ID mismatch",
    )

    _require(
        manifest.get("evidence_class")
        == "reference_candidate",
        "Invalid reference evidence classification",
    )

    _require(
        manifest.get("source_provenance")
        == EXPECTED_PROVENANCE,
        "Reference source provenance mismatch",
    )

    for flag in FALSE_FLAGS:

        _require(
            manifest.get(flag) is False,
            f"Invalid reference authority flag: {flag}",
        )

    inventory = manifest.get("files")

    _require(
        isinstance(inventory, dict)
        and set(inventory) == FILES,
        "Invalid manifest file inventory",
    )

    for name, item in inventory.items():

        _require(
            isinstance(item, dict)
            and set(item) == {"bytes", "sha256"},
            f"Invalid file metadata: {name}",
        )

        _require(
            type(item["bytes"]) is int
            and 0 < item["bytes"] <= MAX_FILE_BYTES,
            f"Invalid declared file size: {name}",
        )

        _require(
            _valid_digest(item["sha256"]),
            f"Invalid file digest: {name}",
        )

    calculated_id = hashlib.sha256(
        json.dumps(
            inventory,
            sort_keys=True,
            separators=(",", ":"),
        ).encode()
    ).hexdigest()

    _require(
        calculated_id == expected_snapshot_id,
        "Snapshot inventory digest mismatch",
    )

    # Parse private copies of the exact verified bytes.
    # Never reopen the original files for parsing.

    with tempfile.TemporaryDirectory(
        prefix="dsp-reference-verified-"
    ) as temporary:

        staging = Path(temporary)

        for name in sorted(FILES):

            raw = _read_regular_file(
                root / name,
                MAX_FILE_BYTES,
            )

            actual = {
                "bytes": len(raw),
                "sha256": hashlib.sha256(raw).hexdigest(),
            }

            _require(
                actual == inventory[name],
                f"Snapshot file fingerprint mismatch: {name}",
            )

            (staging / name).write_bytes(raw)

        catalog = ReferenceCatalog.from_directory(staging)

    _require(
        type(manifest.get("record_count")) is int
        and manifest["record_count"] > 0
        and len(catalog.records)
        == manifest["record_count"],
        "Snapshot record count mismatch",
    )

    for key, actual in (
        (
            "exchange_counts",
            dict(Counter(
                record.exchange
                for record in catalog.records
            )),
        ),
        (
            "category_counts",
            dict(Counter(
                record.category
                for record in catalog.records
            )),
        ),
    ):

        declared = manifest.get(key)

        _require(
            isinstance(declared, dict)
            and all(
                type(value) is int and value > 0
                for value in declared.values()
            )
            and declared == actual,
            f"Snapshot {key} mismatch",
        )

    return catalog


def load_verified_reference_snapshot(
    directory: str | Path,
    *,
    expected_snapshot_id: str,
) -> ReferenceCatalog:

    try:

        return _load_snapshot(
            Path(directory),
            expected_snapshot_id,
        )

    except ReferenceSnapshotError:
        raise

    except (
        OSError,
        ValueError,
        TypeError,
        KeyError,
        EOFError,
        RuntimeError,
    ) as exc:

        raise ReferenceSnapshotError(
            "Reference snapshot could not be loaded"
        ) from exc
