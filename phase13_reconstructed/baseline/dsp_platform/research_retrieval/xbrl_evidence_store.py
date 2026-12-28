"""Read-only access to pinned public financial evidence."""

import json
import re

from hashlib import sha256

from dsp_platform.research_retrieval.xbrl_financial_statements import (
    ISSUERS,
)


TRUSTED_MANIFEST_HASH = (
    "e050719687c3955ab33d8251d548e4a55"
    "af1bc92ae206b5dda25849c904e873a"
)

MAX_OBJECT_BYTES = 30_000_000


class EvidenceIntegrityError(ValueError):
    pass


class XbrlEvidenceStore:

    def __init__(self, storage):

        self._storage = storage

    def _read(self, key, digest, expected_size=None):

        if not isinstance(digest, str) or not re.fullmatch(
            r"[a-f0-9]{64}", digest
        ):
            raise EvidenceIntegrityError("Invalid digest")

        data = self._storage.get(key)

        if not isinstance(data, bytes):
            raise EvidenceIntegrityError("Evidence unavailable")

        if len(data) > MAX_OBJECT_BYTES:
            raise EvidenceIntegrityError("Evidence exceeds size limit")

        if expected_size is not None and len(data) != expected_size:
            raise EvidenceIntegrityError("Evidence size mismatch")

        if sha256(data).hexdigest() != digest:
            raise EvidenceIntegrityError("Evidence hash mismatch")

        return data

    def _manifest(self):

        digest = TRUSTED_MANIFEST_HASH

        raw = self._read(
            f"public-evidence/manifests/{digest}.json",
            digest,
        )

        manifest = json.loads(raw)

        if manifest.get("schema_version") != 1:
            raise EvidenceIntegrityError("Unsupported manifest version")

        objects = manifest.get("objects")

        if not isinstance(objects, list) or len(objects) != 8:
            raise EvidenceIntegrityError("Invalid manifest inventory")

        return objects

    def load_normalized_source(self, ticker):

        ticker = str(ticker).strip().upper()

        config = ISSUERS.get(ticker)

        if config is None:
            raise EvidenceIntegrityError("Unsupported issuer")

        objects = self._manifest()

        def load(filename):

            matches = [
                item for item in objects
                if item.get("ticker") == ticker
                and item.get("filename") == filename
            ]

            if len(matches) != 1:
                raise EvidenceIntegrityError(
                    "Missing or ambiguous evidence object"
                )

            item = matches[0]

            if item.get("authorized_for_valuation") is not False:
                raise EvidenceIntegrityError("Unexpected authorization")

            if item.get("financial_evidence_verified") is not False:
                raise EvidenceIntegrityError("Unexpected verification status")

            digest = item["sha256"]

            key = f"public-evidence/sha256/{digest}"

            if item["object_key"] != key:
                raise EvidenceIntegrityError("Invalid object key")

            if item.get("source_document_hash") != config["source_hash"]:
                raise EvidenceIntegrityError("Source document mismatch")

            if item.get("source_url") != config["source_url"]:
                raise EvidenceIntegrityError("Source URL mismatch")

            return self._read(key, digest, item["bytes"])

        original = load(f"{ticker}-FY2026.html")

        original_hash = sha256(original).hexdigest()

        if original_hash != config["source_hash"]:
            raise EvidenceIntegrityError("Original filing mismatch")

        normalized = json.loads(
            load(f"{ticker}-FY2026-normalized-facts.json")
        )

        if normalized.get("source_hash") != original_hash:
            raise EvidenceIntegrityError("Normalized evidence mismatch")

        if normalized.get("source_url") != config["source_url"]:
            raise EvidenceIntegrityError("Normalized source URL mismatch")

        if normalized.get("ticker") != ticker:
            raise EvidenceIntegrityError("Ticker mismatch")

        if normalized.get("issuer_cik") != config["cik"]:
            raise EvidenceIntegrityError("Issuer mismatch")

        if normalized.get("authorized_for_valuation") is not False:
            raise EvidenceIntegrityError("Unexpected valuation authorization")

        if normalized.get("financial_evidence_verified") is not False:
            raise EvidenceIntegrityError("Unexpected verification status")

        return normalized
