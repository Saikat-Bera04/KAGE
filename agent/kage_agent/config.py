"""Environment parsing. Keys and API tokens come from the environment only."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

PROVIDERS = ("rules", "anthropic", "openai", "gemini")
PROVIDER_KEY_VARS = {
    "anthropic": "ANTHROPIC_API_KEY",
    "openai": "OPENAI_API_KEY",
    "gemini": "GEMINI_API_KEY",
}


class ConfigError(ValueError):
    pass


@dataclass(frozen=True)
class Config:
    keys_file: Path
    operator_url: str
    operator_api_token: str
    port: int
    cors_origin: str
    llm_provider: str
    llm_model: str | None
    llm_timeout_s: float
    token_decimals: int
    kage_cli: str


def load_config(env: dict[str, str] | None = None) -> Config:
    if env is None:
        load_dotenv()
        env = dict(os.environ)

    provider = env.get("LLM_PROVIDER", "rules").strip().lower() or "rules"
    if provider not in PROVIDERS:
        raise ConfigError(f"LLM_PROVIDER must be one of {', '.join(PROVIDERS)} (got {provider!r})")
    model = (env.get("LLM_MODEL") or "").strip() or None
    if provider != "rules" and not model:
        raise ConfigError(f"LLM_MODEL is required when LLM_PROVIDER={provider} (no default model)")

    keys_file = (env.get("AGENT_KEYS_FILE") or "").strip()
    if not keys_file:
        raise ConfigError("AGENT_KEYS_FILE is required (ML-DSA-87 + ML-KEM keys from `kage keygen`)")

    try:
        port = int(env.get("PORT", "8789"))
        timeout = float(env.get("LLM_TIMEOUT_S", "20"))
        decimals = int(env.get("TOKEN_DECIMALS", "6"))
    except ValueError as exc:
        raise ConfigError(f"Invalid numeric setting: {exc}") from exc

    return Config(
        keys_file=Path(keys_file).expanduser(),
        operator_url=env.get("OPERATOR_URL", "http://localhost:8787").rstrip("/"),
        operator_api_token=env.get("OPERATOR_API_TOKEN", ""),
        port=port,
        cors_origin=env.get("CORS_ORIGIN", "http://localhost:3000"),
        llm_provider=provider,
        llm_model=model,
        llm_timeout_s=timeout,
        token_decimals=decimals,
        kage_cli=env.get("KAGE_CLI", "kage"),
    )
