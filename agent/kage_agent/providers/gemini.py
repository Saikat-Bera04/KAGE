"""Gemini provider: google-genai SDK with a JSON response MIME type."""

from __future__ import annotations

from typing import Any

from ._json import parse_json_object
from .base import ProviderError


class GeminiProvider:
    name = "gemini"

    def __init__(self, model: str, timeout_s: float) -> None:
        try:
            from google import genai
            from google.genai import types
        except ImportError as exc:  # pragma: no cover - optional extra
            raise ProviderError("Install the extra: pip install 'kage-agent[gemini]'") from exc
        self._types = types
        self.model: str | None = model
        # Reads GEMINI_API_KEY; the SDK timeout is in milliseconds.
        self._client = genai.Client(
            http_options=types.HttpOptions(timeout=int(timeout_s * 1000))
        )

    def plan(self, system: str, user: str, schema: dict[str, Any]) -> dict[str, Any]:
        try:
            response = self._client.models.generate_content(
                model=self.model,
                contents=user,
                config=self._types.GenerateContentConfig(
                    system_instruction=system,
                    response_mime_type="application/json",
                ),
            )
        except Exception as exc:  # google-genai raises several error types
            raise ProviderError(f"Gemini API error: {exc}") from exc
        if not response.text:
            raise ProviderError("Gemini returned no text")
        return parse_json_object(response.text)
