import time

import httpx
import respx

from kage_agent.operator_client import OperatorClient
from kage_agent.pipeline import Pipeline
from kage_agent.providers.rules import RulesProvider
from kage_agent.schema import Recipient
from tests.fixtures.demo import (
    ATTACK_TASK,
    ATTACKER,
    HONEST_TASK,
    MANDATE_ID,
    RECIPIENTS,
    SUPPLIER_A,
    TASK_REF,
)

OP = "http://operator.test"
ZERO = "0x" + "00" * 32
RECIPS = [Recipient.model_validate(r) for r in RECIPIENTS]


class FakeCli:
    def __init__(self, text):
        self.text = text
        self.signed = []

    def version(self):
        return "0.1.0"

    def task_open(self, envelope):
        return {"taskRef": TASK_REF, "text": self.text}

    def leaf_sign(self, payload):
        self.signed.append(payload)
        n = len(self.signed)
        return {"leaf": {"hash": "0x" + f"{n:064x}", "recipient": payload["recipient"]},
                "agentKey": "0xabc"}


def wait_done(pipeline, ref, timeout=5.0):
    end = time.time() + timeout
    while time.time() < end:
        t = pipeline.store.get(ref)
        if t and t.status in ("sent", "failed"):
            return t
        time.sleep(0.02)
    raise AssertionError("pipeline did not finish")


def make(text, router):
    cli = FakeCli(text)
    op = OperatorClient(OP, "tok", transport=httpx.MockTransport(router.handler))
    return cli, Pipeline(cli=cli, provider=RulesProvider(), operator=op, decimals=6)


def test_honest_task_signs_and_posts_in_order():
    tips = iter([
        {"seq": "1", "prevLeafHash": ZERO, "spentAfter": "0"},
        {"seq": "2", "prevLeafHash": "0x" + f"{1:064x}", "spentAfter": "180000000"},
    ])
    with respx.mock(base_url=OP, assert_all_called=True) as router:
        nxt = router.get(f"/v1/mandates/{MANDATE_ID}/next").mock(
            side_effect=lambda req: httpx.Response(200, json={"mandateId": MANDATE_ID, **next(tips)})
        )
        post = router.post("/v1/actions").mock(return_value=httpx.Response(202, json={"queued": True}))
        cli, pipeline = make(HONEST_TASK, router)
        ref = pipeline.submit(MANDATE_ID, "0xdead", RECIPS)
        t = wait_done(pipeline, ref)

    assert t.status == "sent"
    assert [r.operator for r in t.results] == ["queued", "queued"]
    assert nxt.call_count == 2 and post.call_count == 2
    # Amounts converted to base units; each leaf chains on the operator's tip
    assert [s["amount"] for s in cli.signed] == ["180000000", "220000000"]
    assert cli.signed[1]["next"]["seq"] == "2"
    assert all(s["taskRef"] == TASK_REF and s["mandateId"] == MANDATE_ID for s in cli.signed)
    assert post.calls[0].request.headers["authorization"] == "Bearer tok"


def test_operator_422_is_recorded_not_retried():
    with respx.mock(base_url=OP) as router:
        router.get(f"/v1/mandates/{MANDATE_ID}/next").mock(
            return_value=httpx.Response(200, json={"seq": "3", "prevLeafHash": ZERO, "spentAfter": "400"})
        )
        post = router.post("/v1/actions").mock(side_effect=[
            httpx.Response(202, json={"queued": True}),
            httpx.Response(422, json={"error": {"code": "V2", "message": "Recipient not permitted"}}),
        ])
        cli, pipeline = make(ATTACK_TASK, router)
        t = wait_done(pipeline, pipeline.submit(MANDATE_ID, "0xdead", RECIPS))

    assert t.status == "sent"
    # The agent signed the injected payment: it is not trusted to enforce the mandate.
    assert [s["recipient"] for s in cli.signed] == [SUPPLIER_A, ATTACKER]
    assert [(r.operator, r.code) for r in t.results] == [("queued", None), ("rejected", "V2")]
    assert post.call_count == 2


def test_operator_down_fails_the_task():
    with respx.mock(base_url=OP) as router:
        router.get(f"/v1/mandates/{MANDATE_ID}/next").mock(side_effect=httpx.ConnectError("down"))
        _, pipeline = make(HONEST_TASK, router)
        t = wait_done(pipeline, pipeline.submit(MANDATE_ID, "0xdead", RECIPS))
    assert t.status == "failed"
    assert "unreachable" in (t.error or "")
