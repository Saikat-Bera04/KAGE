"""AI providers. Each returns parsed JSON for the plan schema."""

from __future__ import annotations

from ..config import Config
from .base import Provider, ProviderError


def make_provider(config: Config) -> Provider:
    name = config.llm_provider
    if name == "rules":
        from .rules import RulesProvider

        return RulesProvider()
    assert config.llm_model, "LLM_MODEL is required for AI providers"
    if name == "anthropic":
        from .anthropic import AnthropicProvider

        return AnthropicProvider(model=config.llm_model, timeout_s=config.llm_timeout_s)
    if name == "openai":
        from .openai import OpenAIProvider

        return OpenAIProvider(model=config.llm_model, timeout_s=config.llm_timeout_s)
    if name == "gemini":
        from .gemini import GeminiProvider

        return GeminiProvider(model=config.llm_model, timeout_s=config.llm_timeout_s)
    raise ProviderError(f"Unknown provider {name}")


__all__ = ["Provider", "ProviderError", "make_provider"]
