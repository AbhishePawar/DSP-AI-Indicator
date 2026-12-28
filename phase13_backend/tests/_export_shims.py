"""Test-only compatibility shims for external packages omitted from the 112-file VPS export.

As documented in `v2/README.md`, the 112-file source export intentionally omits
`core.exceptions`, `contracts._validation`, `contracts.exceptions`, and
`data_engine.cache` (all of which exist inside the production Docker image
`dsp-production-api-1`).

NEVER deploy or import this file in production. It is used strictly by offline
local test runners outside the production Docker image.
"""

from __future__ import annotations

import sys
import types
from pathlib import Path
from typing import Any, Protocol


def install_export_shims(patch_root: Path) -> None:
    """Install minimal test-only shims for omitted production Docker modules."""
    if str(patch_root) not in sys.path:
        sys.path.insert(0, str(patch_root))

    # 1. core.exceptions
    core_pkg = types.ModuleType("core")
    core_pkg.__path__ = []
    core_exc = types.ModuleType("core.exceptions")

    class DSPAIError(Exception):
        def __init__(self, message: str = "", **kwargs: Any):
            super().__init__(message)
            self.details = kwargs

    core_exc.DSPAIError = DSPAIError
    sys.modules.setdefault("core", core_pkg)
    sys.modules.setdefault("core.exceptions", core_exc)

    # 2. contracts.exceptions & contracts._validation
    contracts_pkg = types.ModuleType("contracts")
    contracts_pkg.__path__ = [str(patch_root / "contracts")]
    contracts_exc = types.ModuleType("contracts.exceptions")

    class ContractValidationError(ValueError):
        pass

    contracts_exc.ContractValidationError = ContractValidationError

    contracts_val = types.ModuleType("contracts._validation")

    def ensure_non_empty_str(value: object, field_name: str = "field") -> str:
        if not isinstance(value, str) or not value.strip():
            raise ContractValidationError(f"{field_name} must be a non-empty string")
        return value.strip()

    contracts_val.ensure_non_empty_str = ensure_non_empty_str

    sys.modules.setdefault("contracts", contracts_pkg)
    sys.modules.setdefault("contracts.exceptions", contracts_exc)
    sys.modules.setdefault("contracts._validation", contracts_val)

    # 3. data_engine.cache (CachePort & InMemoryCache)
    de_pkg = types.ModuleType("data_engine")
    de_pkg.__path__ = [str(patch_root / "data_engine")]
    de_cache = types.ModuleType("data_engine.cache")

    class CachePort(Protocol):
        def get(self, key: str) -> Any: ...
        def set(self, key: str, value: Any, ttl_seconds: int | None = None) -> None: ...
        def clear(self) -> None: ...

    class InMemoryCache:
        def __init__(self, *, default_ttl_seconds: int = 300, max_entries: int = 256):
            self.default_ttl_seconds = default_ttl_seconds
            self.max_entries = max_entries
            self._store: dict[str, Any] = {}

        def get(self, key: str) -> Any:
            return self._store.get(key)

        def set(self, key: str, value: Any, ttl_seconds: int | None = None) -> None:
            self._store[key] = value

        def clear(self) -> None:
            self._store.clear()

    de_cache.CachePort = CachePort
    de_cache.InMemoryCache = InMemoryCache
    sys.modules.setdefault("data_engine", de_pkg)
    sys.modules.setdefault("data_engine.cache", de_cache)

    # 4. Lightweight namespace packages for dsp_platform & dsp_platform.research_retrieval
    dsp_pkg = types.ModuleType("dsp_platform")
    dsp_pkg.__path__ = [str(patch_root / "dsp_platform")]
    rr_pkg = types.ModuleType("dsp_platform.research_retrieval")
    rr_pkg.__path__ = [str(patch_root / "dsp_platform/research_retrieval")]
    sys.modules.setdefault("dsp_platform", dsp_pkg)
    sys.modules.setdefault("dsp_platform.research_retrieval", rr_pkg)
