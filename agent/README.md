# `kage-agent`

The Kage AI agent reads a sealed task, asks an AI model to turn it into payments, signs each payment as an ML-DSA-87 action leaf, and posts it to the operator.

**It is deliberately not trusted to enforce the mandate.** It checks the *format* of its own output (valid addresses, positive amounts with at most 6 decimals, at most 8 actions), never the rules. A prompt-injected line can fool the model and the agent will sign the bad payment. The operator refuses it at intake (`422 V2`); if a compromised operator includes it anyway, the watchtower proves the breach on chain and the operator is slashed.

All hashing, signing and sealing go through `@kage/sdk` via the `kage` CLI (`kage task open`, `kage leaf sign`). Python never re-implements any of it: `taskRef` and EIP-55 checksums come from the SDK.

## Run

```bash
# once: build + link the CLI
(cd ../packages/kage-sdk && npm run build && npm link)
python3 -m venv .venv && .venv/bin/pip install -e ".[dev]"     # add [anthropic] / [openai] / [gemini] as needed
cp .env.example .env   # set AGENT_KEYS_FILE, OPERATOR_API_TOKEN, KAGE_SETTLEMENT_ADDRESS
.venv/bin/python -m kage_agent                                  # http://localhost:8789
```

The default `LLM_PROVIDER=rules` needs no key or network and turns the demo tasks into exactly the expected payments. For an AI provider, set `LLM_PROVIDER`, `LLM_MODEL` (required, no default) and the provider's API key variable.

## HTTP API

| Method + path | Does |
|---|---|
| `GET /health` | `{ ok, provider, model, kageCli, agentKey, kemKey }` (public keys only) |
| `POST /v1/plan` | `{ mandateId, envelope, recipients: [{label, address}] }` → `{ taskRef, text, plan }` (opens + plans, no signing) |
| `POST /v1/tasks` | Same body → `202 { taskRef }`; plans, signs and posts each action in the background |
| `GET /v1/tasks/:taskRef` | `{ taskRef, status, plan?, results: [{ leafHash, operator, code? }], error? }` |

`status` moves `planning → signing → sent | failed`. Opening the envelope happens before the `202` (it yields the `taskRef`), so `opening` is only seen when that step fails. A `422` from the operator is recorded on the action and not retried.

Logs show the `taskRef` prefix and action counts only. The task text is returned only to the caller of `/v1/plan` and `/v1/tasks/:taskRef`.

## Tests

```bash
.venv/bin/ruff check . && .venv/bin/mypy && .venv/bin/pytest
```
