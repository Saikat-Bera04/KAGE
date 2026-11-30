"""HTTP API (stdlib). Task text is only returned to the caller of /v1/plan and
/v1/tasks/:taskRef; logs carry the taskRef and counts only."""

from __future__ import annotations

import json
import logging
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

from pydantic import ValidationError

from .kage_cli import KageCliError
from .pipeline import Pipeline
from .planner import PlanError
from .schema import Recipient

log = logging.getLogger("kage_agent.server")
HEX32 = re.compile(r"^0x[0-9a-fA-F]{64}$")
TASK_PATH = re.compile(r"^/v1/tasks/(0x[0-9a-fA-F]{64})$")
MAX_BODY = 1024 * 1024


class BadRequest(ValueError):
    pass


def parse_task_body(body: Any) -> tuple[str, str, list[Recipient]]:
    if not isinstance(body, dict):
        raise BadRequest("Body must be a JSON object")
    mandate_id = body.get("mandateId")
    envelope = body.get("envelope")
    if not isinstance(mandate_id, str) or not HEX32.match(mandate_id):
        raise BadRequest("mandateId must be a 32-byte 0x hex string")
    if not isinstance(envelope, str) or not re.match(r"^0x[0-9a-fA-F]+$", envelope):
        raise BadRequest("envelope must be 0x-prefixed hex")
    raw_recipients = body.get("recipients", [])
    if not isinstance(raw_recipients, list) or len(raw_recipients) > 8:
        raise BadRequest("recipients must be a list of at most 8 {label, address}")
    try:
        recipients = [Recipient.model_validate(r) for r in raw_recipients]
    except ValidationError as exc:
        raise BadRequest(f"Invalid recipient: {exc.errors()[0]['msg']}") from exc
    return mandate_id.lower(), envelope, recipients


def make_handler(pipeline: Pipeline, info: dict[str, Any], cors_origin: str) -> type:
    class Handler(BaseHTTPRequestHandler):
        server_version = "kage-agent/0.1"

        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            log.debug("%s %s", self.command, self.path.split("?")[0])

        def _send(self, status: int, body: dict[str, Any]) -> None:
            data = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("content-type", "application/json; charset=utf-8")
            self.send_header("content-length", str(len(data)))
            self._cors()
            self.end_headers()
            self.wfile.write(data)

        def _cors(self) -> None:
            self.send_header("access-control-allow-origin", cors_origin)
            self.send_header("access-control-allow-methods", "GET,POST,OPTIONS")
            self.send_header("access-control-allow-headers", "content-type")

        def _error(self, status: int, code: str, message: str, hint: str | None = None) -> None:
            err: dict[str, Any] = {"code": code, "message": message}
            if hint:
                err["hint"] = hint
            self._send(status, {"error": err})

        def _body(self) -> Any:
            length = int(self.headers.get("content-length") or 0)
            if length > MAX_BODY:
                raise BadRequest("Request body too large")
            raw = self.rfile.read(length) if length else b""
            try:
                return json.loads(raw or b"null")
            except json.JSONDecodeError as exc:
                raise BadRequest("Body is not valid JSON") from exc

        def do_OPTIONS(self) -> None:  # noqa: N802
            self.send_response(204)
            self._cors()
            self.end_headers()

        def do_GET(self) -> None:  # noqa: N802
            path = self.path.split("?")[0]
            if path == "/health":
                self._send(200, {"ok": True, **info})
                return
            m = TASK_PATH.match(path)
            if m:
                status = pipeline.store.get(m.group(1))
                if not status:
                    self._error(404, "NOT_FOUND", f"Unknown task {m.group(1)}")
                else:
                    self._send(200, status.to_json())
                return
            self._error(404, "NOT_FOUND", f"Route not found: GET {path}")

        def do_POST(self) -> None:  # noqa: N802
            path = self.path.split("?")[0]
            try:
                if path not in ("/v1/tasks", "/v1/plan"):
                    self._error(404, "NOT_FOUND", f"Route not found: POST {path}")
                    return
                mandate_id, envelope, recipients = parse_task_body(self._body())
                if path == "/v1/plan":
                    task_ref, text = pipeline.open_task(envelope)
                    plan = pipeline.plan(text, recipients)
                    log.info("plan for %s: %d action(s)", task_ref[:10], len(plan.actions))
                    self._send(200, {"taskRef": task_ref, "text": text, "plan": plan.to_json()})
                    return
                task_ref = pipeline.submit(mandate_id, envelope, recipients)
                log.info("task %s accepted", task_ref[:10])
                self._send(202, {"taskRef": task_ref})
            except BadRequest as exc:
                self._error(400, "VALIDATION_ERROR", str(exc))
            except KageCliError as exc:
                status = 422 if exc.code in ("SEAL_ERROR", "VALIDATION_ERROR") else 500
                self._error(status, exc.code, exc.message, exc.hint)
            except PlanError as exc:
                self._error(422, "PLAN_ERROR", str(exc))

    return Handler


def serve(pipeline: Pipeline, port: int, info: dict[str, Any], cors_origin: str,
          host: str = "0.0.0.0") -> ThreadingHTTPServer:
    httpd = ThreadingHTTPServer((host, port), make_handler(pipeline, info, cors_origin))
    httpd.daemon_threads = True
    return httpd
