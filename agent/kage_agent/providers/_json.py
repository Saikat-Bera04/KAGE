from __future__ import annotations

import json
from typing import Any

from .base import ProviderError


def parse_json_object(text: str) -> dict[str, Any]:
    """Parse a JSON object, tolerating a ```json fence some models add."""
    s = text.strip()
    if s.startswith("```"):
        s = s.strip("`")
        s = s[4:] if s.lower().startswith("json") else s
    try:
        out = json.loads(s)
    except json.JSONDecodeError as exc:
        raise ProviderError(f"Model output is not valid JSON: {exc}") from exc
    if not isinstance(out, dict):
        raise ProviderError("Model output is not a JSON object")
    return out
