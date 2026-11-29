# `@kage/operator`

The Kage operator collects agent-signed payment leaves over HTTP, seals them into ML-KEM-1024 + AES-256-GCM batch payloads for the user, operator, and watchtower, and submits ML-DSA-87 signed batch headers to `KageSettlement`. Once a batch passes its challenge window cleanly and finalizes, the operator calls `withdraw` for every leaf and writes a verifiable `receipt.json` per task.

## Running

Copy `.env.example` to `.env`, fill in your Diana/local addresses and keys, and run:

| Variable | Example | Description |
|---|---|---|
| `KAGE_RPC_URL` | `https://evm-testnet.qore.host` | EVM RPC endpoint |
| `KAGE_CHAIN_ID` | `9800` | Expected chain ID |
| `KAGE_SETTLEMENT_ADDRESS` | `0x...` | Deployed `KageSettlement` address |
| `KAGE_DEPLOY_BLOCK` | `0` | Block where event scans start |
| `OPERATOR_KEYS_FILE` | `../.keys/operator.json` | ML-DSA-87 + ML-KEM-1024 key file from `kage keygen` |
| `OPERATOR_PRIVATE_KEY` | `0x...` | EVM gas signer key |
| `WATCHTOWER_ADDRESS` | `qor1...` / `0x...` | Watchtower address added to every sealed batch |
| `PQ_MODE` | `real` | `real` (ML-DSA-87) or `mock` (local `MockPqVerifier`) |
| `PORT` | `8787` | HTTP server port |
| `API_TOKEN` | random string | Bearer token required on `POST` endpoints |
| `BATCH_INTERVAL_MS` | `15000` | Max wait before cutting a non-empty batch |
| `BATCH_MAX_LEAVES` | `8` | Immediate cut threshold (contract max 64) |
| `MAX_PAYLOAD_BYTES` | `24000` | Maximum sealed ciphertext size |
| `DEMO_MODE` | `0` | `1` enables `/v1/demo/*` attack endpoints |
| `RECEIPTS_DIR` | `../receipts` | Output directory for task `receipt.json` files |

```bash
npm run dev
```

Or run both operator and watchtower together from the repository root:

```bash
npm run dev:node
```

## HTTP API

Write endpoints require `Authorization: Bearer $API_TOKEN`.

- `GET /health` → `{ ok, chainId, head, queue, bond }`
- `GET /v1/mandates/:id/next` → `{ mandateId, seq, prevLeafHash, spentAfter }`
- `POST /v1/actions` → `{ queued: true, position, expectedBatchNo }` or `422` violation
- `GET /v1/batches` → batch list without leaf contents
- `GET /v1/batches/:no/proofs` → leaf hashes and Merkle proofs
- `GET /v1/receipts/:taskRef` → `receipt.json` for a settled task
- `POST /v1/demo/*` → demo-only endpoints when `DEMO_MODE=1` (`include-unchecked`, `replay`, `overspend`, `requeue`, `reset`)

## Trust Model

The operator trusts the agent's ML-DSA-87 signature only as proof of intent and re-validates every V1–V6 rule on intake and again before batch submission. It does not trust its own local disk over the chain: on startup it rebuilds state from `KageSettlement` events.

## Limits

- Single operator instance per deployment.
- A watchtower not included in the sealing member set cannot inspect payloads.
- Invalid or mismatched ciphertexts are reported by the watchtower rather than challenged on chain.
- Testnet hackathon prototype; not audited for production funds.
