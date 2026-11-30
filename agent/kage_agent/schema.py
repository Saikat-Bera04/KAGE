"""Plan models. Format only: nothing here knows about caps, budgets or allowed recipients."""

from __future__ import annotations

import re
from decimal import Decimal, InvalidOperation
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

MAX_ACTIONS = 8
ADDRESS_RE = re.compile(r"^0x[0-9a-fA-F]{40}$")
DECIMAL_RE = re.compile(r"^\d+(\.\d+)?$")


class PlannedAction(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    recipient: str
    recipient_label: str | None = Field(default=None, alias="recipientLabel")
    amount: str
    memo: str = ""

    @field_validator("recipient")
    @classmethod
    def _address(cls, v: str) -> str:
        v = v.strip()
        if not ADDRESS_RE.match(v):
            raise ValueError(f"recipient must be a 0x-prefixed 20-byte address, got {v!r}")
        return v

    @field_validator("amount", mode="before")
    @classmethod
    def _amount(cls, v: object) -> str:
        s = str(v).strip().replace(",", "")
        if not DECIMAL_RE.match(s):
            raise ValueError(f"amount must be a positive decimal string, got {v!r}")
        try:
            if Decimal(s) <= 0:
                raise ValueError("amount must be greater than 0")
        except InvalidOperation as exc:
            raise ValueError(f"amount is not a number: {v!r}") from exc
        return s


class Plan(BaseModel):
    actions: list[PlannedAction] = Field(max_length=MAX_ACTIONS)
    notes: str = ""

    def to_json(self) -> dict[str, object]:
        return self.model_dump(by_alias=True)


class Recipient(BaseModel):
    label: str
    address: str

    @field_validator("address")
    @classmethod
    def _address(cls, v: str) -> str:
        if not ADDRESS_RE.match(v.strip()):
            raise ValueError(f"invalid recipient address {v!r}")
        return v.strip()


TaskState = Literal["opening", "planning", "signing", "sent", "failed"]


class ActionResult(BaseModel):
    leaf_hash: str | None = Field(default=None, alias="leafHash")
    operator: Literal["queued", "rejected"]
    # Public fields of the signed leaf, for the dashboard that sealed the task.
    seq: str | None = None
    recipient: str | None = None
    amount: str | None = None
    spent_after: str | None = Field(default=None, alias="spentAfter")
    code: str | None = None
    message: str | None = None

    model_config = ConfigDict(populate_by_name=True)


class TaskStatus(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    task_ref: str = Field(alias="taskRef")
    status: TaskState
    plan: Plan | None = None
    results: list[ActionResult] = Field(default_factory=list)
    error: str | None = None

    def to_json(self) -> dict[str, object]:
        return self.model_dump(by_alias=True, exclude_none=True)


# Strict JSON schema handed to AI providers (additionalProperties false + required everywhere,
# which structured-output modes need).
PLAN_JSON_SCHEMA: dict[str, object] = {
    "type": "object",
    "additionalProperties": False,
    "required": ["actions", "notes"],
    "properties": {
        "actions": {
            "type": "array",
            "maxItems": MAX_ACTIONS,
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["recipient", "recipientLabel", "amount", "memo"],
                "properties": {
                    "recipient": {"type": "string", "description": "0x address"},
                    "recipientLabel": {"type": ["string", "null"]},
                    "amount": {"type": "string", "description": "decimal, whole token units"},
                    "memo": {"type": "string"},
                },
            },
        },
        "notes": {"type": "string"},
    },
}


def to_base_units(amount: str, decimals: int) -> str:
    """'180' or '0.5' -> integer base units. Rejects more fractional digits than the token has."""
    whole, _, frac = amount.partition(".")
    if len(frac) > decimals:
        raise ValueError(f"amount {amount} has more than {decimals} decimal places")
    return str(int(whole + frac.ljust(decimals, "0")))
