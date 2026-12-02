"""python -m kage_agent: config, start-up checks, HTTP server on PORT (8789)."""

from __future__ import annotations

import json
import logging
import sys
from pathlib import Path

from .config import ConfigError, load_config
from .kage_cli import KageCli, KageCliError
from .operator_client import OperatorClient
from .pipeline import Pipeline
from .providers import ProviderError, make_provider
from .server import serve


def public_keys(keys_file: Path) -> dict[str, str | None]:
    try:
        raw = json.loads(keys_file.read_text())
        return {"agentKey": raw["dsa"]["publicKey"], "kemKey": raw["kem"]["publicKey"]}
    except (OSError, KeyError, TypeError, json.JSONDecodeError):
        return {"agentKey": None, "kemKey": None}


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s agent %(message)s",
                        datefmt="%H:%M:%S")
    log = logging.getLogger("kage_agent")
    try:
        config = load_config()
    except ConfigError as exc:
        log.error("config: %s", exc)
        return 1
    if not config.keys_file.exists():
        log.error("AGENT_KEYS_FILE not found: %s (run `kage keygen --out %s`)",
                  config.keys_file, config.keys_file)
        return 1

    cli = KageCli(keys_file=config.keys_file, binary=config.kage_cli)
    try:
        version = cli.version()
    except KageCliError as exc:
        log.error("%s%s", exc.message, f" Hint: {exc.hint}" if exc.hint else "")
        return 1

    try:
        provider = make_provider(config)
    except ProviderError as exc:
        log.error("provider: %s", exc)
        return 1

    pipeline = Pipeline(
        cli=cli,
        provider=provider,
        operator=OperatorClient(config.operator_url, config.operator_api_token),
        decimals=config.token_decimals,
    )
    info = {
        "provider": config.llm_provider,
        "model": config.llm_model,
        "kageCli": version,
        # Public halves only (plain JSON read; never the secret keys).
        **public_keys(config.keys_file),
    }
    httpd = serve(pipeline, config.port, info, config.cors_origin)
    log.info("kage agent %s · provider %s%s · kage %s · http://127.0.0.1:%d",
             "0.1.0", config.llm_provider,
             f" ({config.llm_model})" if config.llm_model else "", version, config.port)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
