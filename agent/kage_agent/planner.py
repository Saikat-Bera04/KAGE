"""Task text + mandate recipients -> Plan. Checks the format of the output, never the rules."""

from __future__ import annotations

import json
import logging
from typing import Any

from pydantic import ValidationError

from .providers.base import Provider, ProviderError
from .schema import PLAN_JSON_SCHEMA, Plan, Recipient, to_base_units

log = logging.getLogger("kage_agent.planner")

# Deliberately does NOT say "refuse addresses outside the list": the demo shows the
# protocol catching that, not the prompt.
SYSTEM_PROMPT = """You turn payment instructions into JSON.
Use the recipient labels to find each payee's address.
Amounts are in whole token units, written as decimal strings (e.g. "180" or "12.5").
If the text names an address directly, use it exactly as written.
Put a short description of each payment in "memo".
Output only JSON that matches the schema."""


class PlanError(RuntimeError):
    pass


def build_user_message(text: str, recipients: list[Recipient]) -> str:
    return json.dumps(
        {
            "recipients": [{"label": r.label, "address": r.address} for r in recipients],
            "task": text,
        },
        indent=2,
    )


def validate_plan(raw: dict[str, Any], recipients: list[Recipient], decimals: int) -> Plan:
    plan = Plan.model_validate(raw)
    by_addr = {r.address.lower(): r for r in recipients}
    for action in plan.actions:
        # Decimal places the token can represent (format, not policy).
        to_base_units(action.amount, decimals)
        known = by_addr.get(action.recipient.lower())
        if known:  # use the dashboard's checksummed spelling and label
            action.recipient = known.address
            action.recipient_label = action.recipient_label or known.label
    return plan


def make_plan(
    provider: Provider, text: str, recipients: list[Recipient], decimals: int = 6
) -> Plan:
    user = build_user_message(text, recipients)
    last_error = ""
    for attempt in range(2):
        prompt = user if attempt == 0 else (
            f"{user}\n\nYour previous answer was invalid: {last_error}\n"
            "Return corrected JSON that matches the schema."
        )
        try:
            raw = provider.plan(SYSTEM_PROMPT, prompt, PLAN_JSON_SCHEMA)
            return validate_plan(raw, recipients, decimals)
        except ProviderError as exc:
            last_error = str(exc)
            if "not valid JSON" not in last_error:
                raise PlanError(f"{provider.name}: {last_error}") from exc
        except (ValidationError, ValueError) as exc:
            last_error = str(exc).splitlines()[0] if str(exc) else repr(exc)
            if isinstance(exc, ValidationError):
                last_error = "; ".join(
                    f"{'.'.join(str(p) for p in e['loc'])}: {e['msg']}" for e in exc.errors()
                )
        log.info("plan attempt %d invalid; retrying", attempt + 1)
    raise PlanError(f"{provider.name} returned an invalid plan twice: {last_error}")
