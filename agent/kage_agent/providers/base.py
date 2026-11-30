from __future__ import annotations

from typing import Any, Protocol


class ProviderError(RuntimeError):
    """Raised when a provider cannot produce JSON (network, refusal, invalid output)."""


class Provider(Protocol):
    name: str
    model: str | None

    def plan(self, system: str, user: str, schema: dict[str, Any]) -> dict[str, Any]:
        """Return the model's JSON answer, parsed. Raise ProviderError on failure."""
        ...
