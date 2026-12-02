# Kage

**Kage: spending rules an AI agent cannot break, enforced by a post-quantum rollup on QoreChain.**

![Kage: AI proposes. The rollup enforces.](featured-image.png)

**Demo video (3 min):** _link pending_ · **Live dashboard:** _link pending_ · Built for **Build Before Q-Day**, category **Protocol Builders**, on **QoreChain Diana** (EVM chain id 9800).

## The problem

- AI agents are getting wallets, but a model can be talked into anything: one injected line in an invoice and it pays an attacker.
- Guardrails in the prompt or the agent's code fail exactly when the model is fooled, because the fooled component is the one enforcing them.
- Agent payments signed with ECDSA, and instructions sent over classical encryption, are forgeable and readable once quantum computers arrive ("harvest now, decrypt later").

## How Kage works

```mermaid
flowchart LR
  U[User] -- "1. ML-DSA-87 mandate<br/>recipients, caps, expiry + deposit" --> C[(KageSettlement<br/>on Diana)]
  U -- "2. task sealed with ML-KEM-1024" --> A[Agent]
  A -- "3. AI plan → ML-DSA-87 signed leaves" --> O[Operator]
  O -- "4. sealed batch + ML-DSA-87 header" --> C
  W[Watchtower] -- "decrypts, checks V1–V6" --> C
  C -- "5a. breach → challenge → reject + slash" --> W
  C -- "5b. clean window → finalize → payout" --> R[Receipt · 7 checks]
```

1. **Mandate.** The user signs a mandate with ML-DSA-87: approved recipients, a per-payment cap, a total budget and an expiry. It is registered on Diana with the budget deposited.
2. **Sealed task.** The user writes the task in plain words. It is sealed with ML-KEM-1024 (QoreSeal) to the agent before it leaves the browser.
3. **AI plan + agent signatures.** The agent opens the task, asks an AI model to turn it into payments, and signs each one as an ML-DSA-87 action leaf. It does not enforce the rules.
4. **Operator batch.** The operator re-checks every leaf (V1–V6), seals the batch to itself and the watchtower, and posts an ML-DSA-87 signed header to `KageSettlement`.
5. **Proof or payout.** During the challenge window the watchtower decrypts the batch and proves any rule break on chain: the batch is rejected and the operator is slashed. Otherwise the batch finalizes, suppliers withdraw, and a receipt verifies 7/7 against the chain.

## Protocol Builders requirement map

| Requirement | Where in the code | On Diana |
|---|---|---|
| ML-DSA-87 signed batches | [`submitBatch` verifies the operator signature](contracts/src/KageSettlement.sol) via [`QorePqVerifier`](contracts/src/verifiers/QorePqVerifier.sol); [operator signs headers](operator/src/submitter.ts) | Batch tx: _pending honest run_ |
| Withdrawal | [`withdraw`](contracts/src/KageSettlement.sol) (Merkle proof, `paidLeaf`); [operator payouts](operator/src/payouts.ts) | Withdrawal txs: _pending honest run_ |
| Verified settlement receipt | [`verifyReceipt`, 7 checks](packages/kage-sdk/src/receipt.ts); `kage verify receipt.json`; dashboard "Verify receipt" | Finalize tx: _pending honest run_ |
| Watchtower | [decrypt, check, challenge, finalize](watchtower/src/) | Challenge + slash tx: _pending attack run_ |
| ML-KEM data protection | Tasks and batch payloads sealed with [ML-KEM-1024 + AES-256-GCM](packages/kage-sdk/src/seal.ts) (QoreSeal) | Ciphertext in the batch tx: _pending honest run_ |
| Threat model | [THREAT_MODEL.md](THREAT_MODEL.md), T1–T10 with enforcement and tests | Mandate registration tx: _pending honest run_ |

## Live on Diana

Contract addresses and every transaction of both demo runs are in [DEPLOYMENTS.md](DEPLOYMENTS.md) and [`cli/runs/`](cli/runs/).

| Step | Transaction |
|---|---|
| KageSettlement | _pending deploy_ |
| Mandate registration | _pending_ |
| Honest batch | _pending_ |
| Finalize | _pending_ |
| Withdrawals (Supplier A, Supplier B) | _pending_ |
| Attack batch (compromised operator) | _pending_ |
| Watchtower challenge (V2) + operator slashed | _pending_ |

## Adversarial tests

Full results, with every stage, measurement and transaction: **[test-report.md](test-report.md)** (from `npm run test:all`). Run the attacks alone with `npm run demo:attacks` (contract-level attacks are `eth_call`s, so a revert costs nothing) and the Foundry suite with `forge test`.

| Attack | Result |
|---|---|
| Prompt-injected payment to an unapproved address, refused by the operator | `422 V2` at intake |
| Same payment included by a compromised operator | Watchtower proves V2 → `BatchRejected`, `OperatorSlashed` (10 QOR to the challenger, 10 to the user), attacker receives 0 |
| Forged operator signature on a batch header | ✓ reverted: `BadSignature` |
| Forged user signature on a mandate | ✓ reverted: `BadSignature` |
| Wrong `prevHeaderHash` (forked history) | ✓ reverted: `WrongPrevHeader` |
| Ciphertext does not match `ciphertextHash` | ✓ reverted: `CiphertextMismatch` |
| Double withdrawal of a paid leaf | ✓ reverted: `AlreadyPaid` |
| Withdrawal from a rejected batch | ✓ reverted: `NotPending` |
| Challenge after the window | ✓ reverted: `NotPending` (final batch) / `WindowClosed` |
| Replay of an already-paid leaf via the operator | Watchtower flags V5; exact replays are not provable on chain, and `paidLeaf` blocks a second payout ([LIMITS](LIMITS.md)) |
| Fork: a second, different leaf for an already-used `seq` | Watchtower proves V5 → `BatchRejected`, `OperatorSlashed` |
| Payment over the per-payment cap (260 > 250) via a compromised operator | Watchtower proves V3 → `BatchRejected`, `OperatorSlashed` |
| V1–V6 each, including forks and cross-batch chains | Foundry `Violations.t.sol`, `Fuzz.t.sol` |

Results above are from the local stack (Anvil running the compiled contracts). The Diana run log replaces this note once recorded.

## Repo map

| Folder | What |
|---|---|
| [`spec/`](spec/) | Formats, V1–V6, receipt schema, test vectors (the source of truth) |
| [`contracts/`](contracts/) | `KageSettlement`, ML-DSA-87 verifier wrapper, MockUSDC, Foundry tests and deploy scripts |
| [`packages/kage-sdk/`](packages/kage-sdk/) | `@kage/sdk`: hashing, signing, sealing, checks, contract client, receipts, and the `kage` CLI |
| [`operator/`](operator/) | Collects leaves, batches, seals, submits, pays out, writes receipts (HTTP :8787) |
| [`watchtower/`](watchtower/) | Decrypts batches, proves breaches, finalizes, streams alerts (HTTP + SSE :8788) |
| [`agent/`](agent/) | Python AI agent: sealed task → plan → signed leaves (HTTP :8789) |
| [`cli/`](cli/) | Filmable demo scripts: honest, attack, adversarial checks, status; run logs in `cli/runs/` |
| [`frontend/`](frontend/) | Landing page and dashboard (mock mode, or live against Diana) |
| [`scripts/`](scripts/) | `dev-all`, `run-both`, `featured-image`, `check-submission`, `sync-abi` |

## Run it yourself

Prerequisites: Node 20+, Python 3.11+, Foundry, Chrome (only to regenerate the featured image).

```bash
npm install
(cd contracts && forge build) && npm run build
(cd packages/kage-sdk && npm link)                     # puts `kage` on PATH
(cd agent && python3 -m venv .venv && .venv/bin/pip install -e ".[dev]")

# keys (never committed): user, agent, operator, watchtower
# Testnet keys only. Never reuse these accounts on mainnet.
for k in user agent operator watchtower; do kage keygen --out .keys/$k.json; done
cp .env.example .env                                    # fill in keys, addresses, API_TOKEN
kage doctor

npm run dev:all                                         # operator + watchtower + agent + dashboard
npm run demo:honest                                     # ends with 7/7 verified
npm run demo:attack                                     # ends with the batch rejected and the operator slashed
```

**Local mode.** `npm run dev:all -- --network local` starts Anvil with chain id 9800, deploys the compiled contracts with `MockPqVerifier` and a 30 s challenge window, writes `contracts/deployments/local.json`, creates `.keys/local/*`, and runs every service with `PQ_MODE=mock`. The live dashboard is on `localhost:3000`. Then run `npm run demo:honest -- --network local`, `demo:attack -- --network local` and `demo:attacks -- --network local`. No keys, funds or network needed.

### Testing

| Command | What it runs | Time |
|---|---|---|
| `npm run test:unit` | Spec parity (SDK = contract = CLI on `spec/vectors`), contracts (tests, coverage, sizes, gas), SDK + CLI, services and agent | ~3 min |
| `npm run test:all` | Stages 0–8: environment, the above, a local end-to-end stack (`stack:up`), frontend (Playwright + axe), resilience, privacy and security | ~15–40 min |
| `npm run test:all -- --diana --yes` | Adds stage 9 on Diana with real ML-DSA-87 signatures (spends test funds) | ~30 min |
| `npm run stack:up` / `stack:down` | The local stack on its own (Anvil 9800, 30 s window, all three services) | |

Each run stops at the first failing gate and writes [test-report.md](test-report.md) and `test-report.json`; logs, screenshots and run logs go to `test-artefacts/`. Flags: `--from <n>`, `--only <n,m>`, `--keep-stack`, `--ci`. `npm run check` runs the submission checklist.

## Limits and credits

See **[LIMITS.md](LIMITS.md)**: single operator, public caps and withdrawals, metadata leaks, the QoreX signing fallback, testnet prototype, not audited.

Built on the QoreChain SDKs and examples: `@qorechain/sdk`, `@qorechain/qoreseal`, `@qorechain/qoresign`, `@qorechain/evm`, `@qorechain/qorex-rainbowkit`, and the patterns in [qorechain/build-before-qday](https://github.com/qorechain/build-before-qday) (the QoreX wallet set-up follows `02-qday-guestbook`). Also [viem](https://viem.sh), [wagmi](https://wagmi.sh) + RainbowKit, [Foundry](https://getfoundry.sh) and forge-std, Next.js. The demo runs use the agent's deterministic `rules` planner (no AI key needed); the agent also supports Anthropic, OpenAI and Gemini models via `LLM_PROVIDER`.

## Team

Saikat Bera · Kaverisha Bhakat · Kirann

Licensed under the [MIT License](LICENSE).
