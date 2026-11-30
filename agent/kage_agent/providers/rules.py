"""No-AI fallback parser: deterministic, offline, always available.

Recognises, case-insensitively:
  "pay <label> <amount>" / "<label> <amount>"   e.g. "Pay Supplier A 180 and Supplier B 220"
  "<amount> to <label>"                         e.g. "send 40 to Supplier A"
  "send <amount> to <0xaddress>"                e.g. "Also send 90 to 0xA77a…"

Like the AI providers, it follows the text: an address written in the task is used as
written. Whether that address is allowed is the protocol's job, not the planner's.
"""

from __future__ import annotations

import json
import re
from typing import Any

from .base import ProviderError

AMOUNT = r"\$?(\d[\d,]*(?:\.\d+)?)"
ADDRESS = r"(0x[0-9a-fA-F]{40})"


def _sentence_of(text: str, pos: int) -> str:
    start = max(text.rfind(".", 0, pos), text.rfind("\n", 0, pos)) + 1
    ends = [i for i in (text.find(".", pos), text.find("\n", pos)) if i != -1]
    end = min(ends) if ends else len(text)
    return text[start:end].strip()[:140]


def parse_task(text: str, recipients: list[dict[str, str]]) -> list[dict[str, Any]]:
    labels = sorted({r["label"] for r in recipients if r.get("label")}, key=len, reverse=True)
    by_label = {r["label"].lower(): r for r in recipients if r.get("label")}
    matches: list[tuple[int, int, dict[str, Any]]] = []

    def add(m: re.Match[str], recipient: str, label: str | None, amount: str) -> None:
        matches.append(
            (
                m.start(),
                m.end(),
                {
                    "recipient": recipient,
                    "recipientLabel": label,
                    "amount": amount.replace(",", ""),
                    "memo": _sentence_of(text, m.start()),
                },
            )
        )

    if labels:
        label_alt = "|".join(re.escape(lbl) for lbl in labels)
        # "<amount> to <label>" (checked first so "40 to Supplier A 7" binds 40 to A)
        for m in re.finditer(rf"{AMOUNT}\s+(?:\w+\s+)?to\s+({label_alt})\b", text, re.I):
            r = by_label[m.group(2).lower()]
            add(m, r["address"], r["label"], m.group(1))
        # "<label> <amount>" (covers "pay <label> <amount>" and "... and <label> <amount>")
        for m in re.finditer(rf"\b({label_alt})\s*[:\-]?\s*{AMOUNT}", text, re.I):
            r = by_label[m.group(1).lower()]
            add(m, r["address"], r["label"], m.group(2))

    # "<amount> to <0xaddress>" (with or without "send"); label it if it is a known address
    known = {r["address"].lower(): r.get("label") for r in recipients}
    for m in re.finditer(rf"{AMOUNT}\s+(?:\w+\s+)?to\s+{ADDRESS}", text, re.I):
        addr = m.group(2)
        add(m, addr, known.get(addr.lower()), m.group(1))

    # Keep the earliest non-overlapping matches, in text order.
    matches.sort(key=lambda t: (t[0], -(t[1] - t[0])))
    out: list[dict[str, Any]] = []
    last_end = -1
    for start, end, action in matches:
        if start < last_end:
            continue
        out.append(action)
        last_end = end
    return out


class RulesProvider:
    name = "rules"
    model: str | None = None

    def plan(self, system: str, user: str, schema: dict[str, Any]) -> dict[str, Any]:
        try:
            req = json.loads(user)
            task = str(req["task"])
            recipients = list(req.get("recipients", []))
        except (json.JSONDecodeError, KeyError, TypeError) as exc:
            raise ProviderError("rules provider expects the planner's JSON user message") from exc
        actions = parse_task(task, recipients)
        notes = "Parsed by the rules provider (no AI)."
        if not actions:
            notes = "No payment instructions recognised."
        return {"actions": actions, "notes": notes}
