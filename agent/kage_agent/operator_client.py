"""Tiny client for the Kage operator API."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import httpx


class OperatorError(RuntimeError):
    pass


@dataclass
class PostResult:
    status: int
    body: dict[str, Any]


class OperatorClient:
    def __init__(self, base_url: str, api_token: str, timeout_s: float = 15.0,
                 transport: httpx.BaseTransport | None = None) -> None:
        headers = {"content-type": "application/json"}
        if api_token:
            headers["authorization"] = f"Bearer {api_token}"
        self._http = httpx.Client(base_url=base_url, headers=headers, timeout=timeout_s,
                                  transport=transport)

    def next_tip(self, mandate_id: str) -> dict[str, str]:
        try:
            res = self._http.get(f"/v1/mandates/{mandate_id}/next")
        except httpx.HTTPError as exc:
            raise OperatorError(f"Operator unreachable: {exc}") from exc
        if res.status_code != 200:
            raise OperatorError(f"GET next failed: HTTP {res.status_code} {res.text[:200]}")
        body = res.json()
        return {
            "seq": str(body["seq"]),
            "prevLeafHash": str(body["prevLeafHash"]),
            "spentAfter": str(body["spentAfter"]),
        }

    def post_action(self, leaf: dict[str, Any], agent_key: str) -> PostResult:
        try:
            res = self._http.post("/v1/actions", json={"leaf": leaf, "agentKey": agent_key})
        except httpx.HTTPError as exc:
            raise OperatorError(f"Operator unreachable: {exc}") from exc
        try:
            body = res.json()
        except ValueError:
            body = {"raw": res.text[:200]}
        return PostResult(status=res.status_code, body=body if isinstance(body, dict) else {})

    def close(self) -> None:
        self._http.close()
