"""OpenAI provider: Chat Completions with JSON-schema response format."""

from __future__ import annotations

from typing import Any

from ._json import parse_json_object
from .base import ProviderError


class OpenAIProvider:
    name = "openai"

    def __init__(self, model: str, timeout_s: float) -> None:
        try:
            import openai
        except ImportError as exc:  # pragma: no cover - optional extra
            raise ProviderError("Install the extra: pip install 'kage-agent[openai]'") from exc
        self._openai = openai
        self.model: str | None = model
        self._client = openai.OpenAI(timeout=timeout_s, max_retries=1)  # reads OPENAI_API_KEY

    def plan(self, system: str, user: str, schema: dict[str, Any]) -> dict[str, Any]:
        try:
            response = self._client.chat.completions.create(
                model=self.model,
                messages=[
                    {"role": "system", "content": system},
                    {"role": "user", "content": user},
                ],
                response_format={
                    "type": "json_schema",
                    "json_schema": {"name": "kage_plan", "schema": schema, "strict": True},
                },
            )
        except self._openai.OpenAIError as exc:
            raise ProviderError(f"OpenAI API error: {exc}") from exc
        content = response.choices[0].message.content if response.choices else None
        if not content:
            raise ProviderError("OpenAI returned no content")
        return parse_json_object(content)
