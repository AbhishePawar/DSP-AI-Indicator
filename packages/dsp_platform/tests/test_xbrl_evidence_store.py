from hashlib import sha256

import pytest

from dsp_platform.research_retrieval.xbrl_evidence_store import (
    XbrlEvidenceStore,
    EvidenceIntegrityError,
)


class MemoryStorage:

    def __init__(self, objects=None):

        self.objects = objects or {}

    def get(self, key):

        return self.objects.get(key)


def test_valid_object_integrity():

    raw = b"financial document"
    digest = sha256(raw).hexdigest()

    store = XbrlEvidenceStore(
        MemoryStorage({"document": raw})
    )

    assert store._read(
        "document", digest, len(raw)
    ) == raw


def test_tampered_object_rejected():

    digest = sha256(b"original").hexdigest()

    store = XbrlEvidenceStore(
        MemoryStorage({"document": b"tampered"})
    )

    with pytest.raises(
        EvidenceIntegrityError,
        match="hash mismatch",
    ):

        store._read("document", digest)


def test_missing_object_rejected():

    store = XbrlEvidenceStore(MemoryStorage())

    with pytest.raises(
        EvidenceIntegrityError,
        match="unavailable",
    ):

        store._read("document", "a" * 64)


def test_wrong_size_rejected():

    raw = b"financial document"

    store = XbrlEvidenceStore(
        MemoryStorage({"document": raw})
    )

    with pytest.raises(
        EvidenceIntegrityError,
        match="size mismatch",
    ):

        store._read(
            "document",
            sha256(raw).hexdigest(),
            999,
        )


@pytest.mark.parametrize(
    "digest",
    ["", "invalid", "A" * 64, "../object", "a" * 63],
)
def test_invalid_digest_rejected(digest):

    store = XbrlEvidenceStore(MemoryStorage())

    with pytest.raises(
        EvidenceIntegrityError,
        match="Invalid digest",
    ):

        store._read("document", digest)


def test_unsupported_issuer_rejected():

    store = XbrlEvidenceStore(MemoryStorage())

    with pytest.raises(
        EvidenceIntegrityError,
        match="Unsupported issuer",
    ):

        store.load_normalized_source("UNKNOWN")


def test_missing_manifest_rejected():

    store = XbrlEvidenceStore(MemoryStorage())

    with pytest.raises(
        EvidenceIntegrityError,
        match="unavailable",
    ):

        store.load_normalized_source("INFY")


def test_invalid_storage_response():

    store = XbrlEvidenceStore(
        MemoryStorage({"document": "not bytes"})
    )

    with pytest.raises(
        EvidenceIntegrityError,
        match="unavailable",
    ):

        store._read("document", "a" * 64)


def test_oversized_object_rejected(monkeypatch):

    from dsp_platform.research_retrieval import (
        xbrl_evidence_store as module,
    )

    monkeypatch.setattr(
        module,
        "MAX_OBJECT_BYTES",
        4,
    )

    raw = b"12345"

    store = XbrlEvidenceStore(
        MemoryStorage({"document": raw})
    )

    with pytest.raises(
        EvidenceIntegrityError,
        match="size limit",
    ):

        store._read(
            "document",
            sha256(raw).hexdigest(),
        )
