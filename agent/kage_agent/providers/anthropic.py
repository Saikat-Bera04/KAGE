"""Anthropic provider: Messages API with structured outputs (output_config.format json_schema)."""

from __future__ import annotations

from typing import Any

from ._json import parse_json_object
from .base import ProviderError


class AnthropicProvider:
    name = "anthropic"

    def __init__(self, model: str, timeout_s: float) -> None:
        try:
            import anthropic
        except ImportError as exc:  # pragma: no cover - optional extra
            raise ProviderError("Install the extra: pip install 'kage-agent[anthropic]'") from exc
        self._anthropic = anthropic
        self.model: str | None = model
        # Credentials resolve from ANTHROPIC_API_KEY (or an `ant auth login` profile).
        self._client = anthropic.Anthropic(timeout=timeout_s, max_retries=1)

    def plan(self, system: str, user: str, schema: dict[str, Any]) -> dict[str, Any]:
        a = self._anthropic
        try:
            response = self._client.messages.create(
                model=self.model,
                max_tokens=4096,
                system=system,
                messages=[{"role": "user", "content": user}],
                output_config={"format": {"type": "json_schema", "schema": schema}},
            )
        except a.RateLimitError as exc:
            raise ProviderError("Anthropic rate limit reached") from exc
        except a.APIStatusError as exc:
            raise ProviderError(f"Anthropic API error {exc.status_code}: {exc.message}") from exc
        except a.APIConnectionError as exc:
            raise ProviderError("Could not reach the Anthropic API") from exc

        if response.stop_reason == "refusal":
            raise ProviderError("The model declined this request")
        if response.stop_reason == "max_tokens":
            raise ProviderError("Model output was cut off (max_tokens)")
        text = next((b.text for b in response.content if b.type == "text"), "")
        return parse_json_object(text)
