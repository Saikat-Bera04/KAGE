"""Subprocess wrapper for the `kage` CLI (JSON in, JSON out). All crypto lives in @kage/sdk."""

from __future__ import annotations

import json
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

TIMEOUT_S = 20


class KageCliError(RuntimeError):
    def __init__(self, code: str, message: str, hint: str | None = None) -> None:
        super().__init__(f"{code}: {message}" + (f" ({hint})" if hint else ""))
        self.code = code
        self.message = message
        self.hint = hint


class KageCliLike(Protocol):
    def version(self) -> str: ...
    def task_open(self, envelope: str) -> dict[str, Any]: ...
    def leaf_sign(self, payload: dict[str, Any]) -> dict[str, Any]: ...


@dataclass
class KageCli:
    keys_file: Path
    binary: str = "kage"
    timeout_s: float = TIMEOUT_S

    def _run(self, args: list[str], payload: dict[str, Any] | None) -> dict[str, Any]:
        try:
            proc = subprocess.run(
                [self.binary, *args],
                input=json.dumps(payload) if payload is not None else "",
                capture_output=True,
                text=True,
                timeout=self.timeout_s,
                check=False,
            )
        except FileNotFoundError as exc:
            raise KageCliError(
                "NOT_READY",
                f"`{self.binary}` not found on PATH",
                "Run `npm run build && npm link` in packages/kage-sdk.",
            ) from exc
        except subprocess.TimeoutExpired as exc:
            raise KageCliError("TIMEOUT", f"kage {' '.join(args[:2])} timed out") from exc

        lines = [ln for ln in proc.stdout.strip().splitlines() if ln.strip()]
        if not lines:
            raise KageCliError("INTERNAL_ERROR", f"kage produced no output: {proc.stderr.strip()[:300]}")
        try:
            out = json.loads(lines[-1])
        except json.JSONDecodeError as exc:
            raise KageCliError("INTERNAL_ERROR", f"kage output is not JSON: {lines[-1][:200]}") from exc
        if not isinstance(out, dict):
            raise KageCliError("INTERNAL_ERROR", "kage output is not a JSON object")
        if "error" in out:
            err = out["error"] or {}
            raise KageCliError(
                str(err.get("code", "ERROR")), str(err.get("message", "")), err.get("hint")
            )
        if proc.returncode != 0:
            raise KageCliError("INTERNAL_ERROR", f"kage exited {proc.returncode}")
        return out

    def version(self) -> str:
        try:
            proc = subprocess.run(
                [self.binary, "--version"], capture_output=True, text=True, timeout=10, check=False
            )
        except FileNotFoundError as exc:
            raise KageCliError(
                "NOT_READY",
                f"`{self.binary}` not found on PATH",
                "Run `npm run build && npm link` in packages/kage-sdk.",
            ) from exc
        if proc.returncode != 0:
            raise KageCliError("NOT_READY", f"`{self.binary} --version` failed: {proc.stderr.strip()}")
        return proc.stdout.strip()

    def task_open(self, envelope: str) -> dict[str, Any]:
        return self._run(["task", "open", "--keys", str(self.keys_file)], {"envelope": envelope})

    def leaf_sign(self, payload: dict[str, Any]) -> dict[str, Any]:
        return self._run(["leaf", "sign", "--keys", str(self.keys_file)], payload)
