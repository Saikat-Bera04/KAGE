"""open -> plan -> validate format -> for each action: next -> sign -> post.

The agent is deliberately not trusted to enforce the mandate: it signs whatever the
planner produced (if well-formed). The operator, contract and watchtower enforce it.
"""

from __future__ import annotations

import logging
import threading
from dataclasses import dataclass, field
from typing import Any

from .kage_cli import KageCliLike
from .operator_client import OperatorClient, OperatorError
from .planner import make_plan
from .providers.base import Provider
from .schema import ActionResult, Plan, Recipient, TaskStatus, to_base_units

log = logging.getLogger("kage_agent.pipeline")


@dataclass
class TaskStore:
    _tasks: dict[str, TaskStatus] = field(default_factory=dict)
    _lock: threading.Lock = field(default_factory=threading.Lock)

    def put(self, status: TaskStatus) -> None:
        with self._lock:
            self._tasks[status.task_ref.lower()] = status

    def get(self, task_ref: str) -> TaskStatus | None:
        with self._lock:
            t = self._tasks.get(task_ref.lower())
            return t.model_copy(deep=True) if t else None

    def update(self, task_ref: str, **changes: Any) -> None:
        with self._lock:
            t = self._tasks[task_ref.lower()]
            for k, v in changes.items():
                setattr(t, k, v)

    def append_result(self, task_ref: str, result: ActionResult) -> None:
        with self._lock:
            self._tasks[task_ref.lower()].results.append(result)


@dataclass
class Pipeline:
    cli: KageCliLike
    provider: Provider
    operator: OperatorClient
    decimals: int = 6
    store: TaskStore = field(default_factory=TaskStore)

    def open_task(self, envelope: str) -> tuple[str, str]:
        out = self.cli.task_open(envelope)
        return str(out["taskRef"]), str(out["text"])

    def plan(self, text: str, recipients: list[Recipient]) -> Plan:
        return make_plan(self.provider, text, recipients, self.decimals)

    def submit(self, mandate_id: str, envelope: str, recipients: list[Recipient]) -> str:
        """Opens synchronously (taskRef = keccak256(envelope) comes from the SDK), then
        plans, signs and posts in a background thread. Returns the taskRef."""
        task_ref, text = self.open_task(envelope)
        existing = self.store.get(task_ref)
        if existing and existing.status != "failed":
            return task_ref  # idempotent resubmission
        self.store.put(TaskStatus(taskRef=task_ref, status="planning"))
        threading.Thread(
            target=self._run, args=(task_ref, mandate_id, text, recipients), daemon=True
        ).start()
        return task_ref

    def _run(self, task_ref: str, mandate_id: str, text: str, recipients: list[Recipient]) -> None:
        try:
            plan = self.plan(text, recipients)
            self.store.update(task_ref, plan=plan, status="signing")
            log.info("task %s planned: %d action(s)", task_ref[:10], len(plan.actions))
            self.execute(task_ref, mandate_id, plan)
            self.store.update(task_ref, status="sent")
            t = self.store.get(task_ref)
            queued = sum(1 for r in (t.results if t else []) if r.operator == "queued")
            log.info("task %s sent: %d queued, %d rejected", task_ref[:10], queued,
                     len(plan.actions) - queued)
        except Exception as exc:  # noqa: BLE001 - recorded on the task
            log.warning("task %s failed: %s", task_ref[:10], type(exc).__name__)
            self.store.update(task_ref, status="failed", error=str(exc))

    def execute(self, task_ref: str, mandate_id: str, plan: Plan) -> None:
        # One at a time, in plan order: each leaf chains on the previous one.
        for action in plan.actions:
            tip = self.operator.next_tip(mandate_id)
            signed = self.cli.leaf_sign(
                {
                    "mandateId": mandate_id,
                    "recipient": action.recipient,
                    "amount": to_base_units(action.amount, self.decimals),
                    "taskRef": task_ref,
                    "next": tip,
                }
            )
            leaf, agent_key = signed["leaf"], signed["agentKey"]
            details = {
                "leafHash": leaf["hash"],
                "seq": leaf.get("seq"),
                "recipient": leaf.get("recipient"),
                "amount": leaf.get("amount"),
                "spentAfter": leaf.get("spentAfter"),
            }
            res = self.operator.post_action(leaf, agent_key)
            if res.status in (200, 202):
                self.store.append_result(
                    task_ref, ActionResult.model_validate({**details, "operator": "queued"})
                )
            elif res.status == 422:
                # The honest operator refused the leaf. Recorded, not retried.
                err = res.body.get("error", {}) if isinstance(res.body, dict) else {}
                self.store.append_result(
                    task_ref,
                    ActionResult.model_validate(
                        {
                            **details,
                            "operator": "rejected",
                            "code": err.get("code"),
                            "message": err.get("message"),
                        }
                    ),
                )
            else:
                raise OperatorError(f"Operator returned HTTP {res.status}: {res.body}")
