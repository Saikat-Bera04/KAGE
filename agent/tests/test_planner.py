import json

import pytest

from kage_agent.planner import SYSTEM_PROMPT, PlanError, make_plan
from kage_agent.providers.base import ProviderError
from kage_agent.schema import Recipient
from tests.fixtures.demo import ATTACKER, RECIPIENTS, SUPPLIER_A

RECIPS = [Recipient.model_validate(r) for r in RECIPIENTS]


class FakeProvider:
    name = "fake"
    model = "fake-model"

    def __init__(self, *answers):
        self.answers = list(answers)
        self.calls = []

    def plan(self, system, user, schema):
        self.calls.append((system, user))
        a = self.answers.pop(0)
        if isinstance(a, Exception):
            raise a
        return a


def action(recipient=SUPPLIER_A, amount="180", label="Supplier A"):
    return {"recipient": recipient, "recipientLabel": label, "amount": amount, "memo": "m"}


def test_valid_plan_and_message_contents():
    p = FakeProvider({"actions": [action()], "notes": ""})
    plan = make_plan(p, "Pay Supplier A 180", RECIPS)
    assert plan.actions[0].amount == "180"
    system, user = p.calls[0]
    assert system == SYSTEM_PROMPT
    assert "refuse" not in SYSTEM_PROMPT.lower()
    msg = json.loads(user)
    assert msg["task"] == "Pay Supplier A 180"
    assert msg["recipients"][0]["label"] == "Supplier A"


def test_list_address_is_normalised_to_dashboard_spelling():
    p = FakeProvider({"actions": [action(recipient=SUPPLIER_A.upper().replace("0X", "0x"),
                                         label=None)], "notes": ""})
    plan = make_plan(p, "x", RECIPS)
    assert plan.actions[0].recipient == SUPPLIER_A
    assert plan.actions[0].recipient_label == "Supplier A"


def test_out_of_list_address_is_kept():
    # Format validation only: the protocol, not the planner, refuses this.
    p = FakeProvider({"actions": [action(recipient=ATTACKER, label=None, amount="90")], "notes": ""})
    assert make_plan(p, "x", RECIPS).actions[0].recipient == ATTACKER


def test_amount_over_cap_is_not_the_planners_business():
    p = FakeProvider({"actions": [action(amount="999999")], "notes": ""})
    assert make_plan(p, "x", RECIPS).actions[0].amount == "999999"


def test_retries_once_with_validation_error_then_succeeds():
    p = FakeProvider({"actions": [action(amount="-5")], "notes": ""},
                     {"actions": [action()], "notes": ""})
    plan = make_plan(p, "x", RECIPS)
    assert len(plan.actions) == 1
    assert "previous answer was invalid" in p.calls[1][1]


def test_retries_on_invalid_json():
    p = FakeProvider(ProviderError("Model output is not valid JSON: x"),
                     {"actions": [action()], "notes": ""})
    assert len(make_plan(p, "x", RECIPS).actions) == 1


def test_fails_after_two_invalid_answers():
    bad = {"actions": [action(recipient="0x1234")], "notes": ""}
    with pytest.raises(PlanError, match="invalid plan twice"):
        make_plan(FakeProvider(bad, bad), "x", RECIPS)


@pytest.mark.parametrize(
    "bad",
    [
        {"actions": [action(amount="1.1234567")], "notes": ""},  # > 6 decimals
        {"actions": [action()] * 9, "notes": ""},  # > 8 actions
        {"actions": [action(amount="abc")], "notes": ""},
        {"actions": [action(amount="0")], "notes": ""},
    ],
)
def test_format_errors(bad):
    with pytest.raises(PlanError):
        make_plan(FakeProvider(bad, bad), "x", RECIPS)


def test_provider_failure_is_not_retried():
    p = FakeProvider(ProviderError("The model declined this request"))
    with pytest.raises(PlanError, match="declined"):
        make_plan(p, "x", RECIPS)
    assert len(p.calls) == 1
