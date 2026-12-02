# `@kage/watchtower`

The Kage watchtower independently scans `KageSettlement` on QoreChain, decrypts batch payloads with its ML-KEM-1024 secret key, and verifies every leaf against V1–V6 mandate rules and Merkle commitments. When a breach is found, it submits `challengeViolation` on chain to reject the batch and slash the operator; when a batch passes its challenge window cleanly, it finalizes the batch in order.

## Running

Copy `.env.example` to `.env`, configure your RPC, contract address, and keys, and run:

| Variable | Example | Description |
|---|---|---|
| `KAGE_RPC_URL` | `https://evm-testnet.qore.host` | EVM RPC endpoint |
| `KAGE_REST_URL` | `https://api-testnet.qore.host` | QoreChain REST endpoint |
| `KAGE_CHAIN_ID` | `9800` | Expected chain ID |
| `KAGE_SETTLEMENT_ADDRESS` | `0x...` | Deployed `KageSettlement` address |
| `KAGE_DEPLOY_BLOCK` | `0` | Block where event scans start |
| `WATCHTOWER_KEYS_FILE` | `../.keys/watchtower.json` | ML-KEM-1024 + ML-DSA-87 key file |
| `WATCHTOWER_PRIVATE_KEY` | `0x...` | EVM gas signer key |
| `PQ_MODE` | `real` | `real` (ML-DSA-87) or `mock` (local `MockPqVerifier`) |
| `PORT` | `8788` | Alerts HTTP + SSE server port |
| `CORS_ORIGIN` | `http://localhost:3000` | Allowed dashboard origin |
| `POLL_MS` | `2000` | Event polling interval |
| `FINALIZE` | `1` | `1` to finalize clean batches, `0` to disable |
| `SKIP_DOCTOR` | `0` | `1` skips start-up doctor checks (local Anvil) |

```bash
npm run dev
```

Or run both operator and watchtower together from the repository root:

```bash
npm run dev:node
```

## HTTP API

- `GET /health` → `{ ok, lastBlock, batchesSeen, member }`
- `GET /v1/alerts?limit=50` → newest-first alerts (`batch-submitted`, `breach-proven`, `breach-unprovable`, `slashed`, `finalized`, `withdrawn`, `invalid-payload`)
- `GET /v1/events` → Server-Sent Events (`event: alert`) with 15 s heartbeat comments

No leaf amounts, recipients, or task contents are exposed by the alerts API.

## Trust Model

The watchtower trusts **only** the on-chain `KageSettlement` contract state, its own ML-KEM-1024 secret key, and `@kage/sdk` verification logic. It never queries or trusts the operator's HTTP API.

## Limits

- Single operator assumption for batch ordering.
- If the watchtower is not included in a batch's sealing member set, it cannot inspect the payload (`not a member, cannot inspect`) and continues finalizing cleanly.
- Ciphertext hash mismatches or malformed payloads are reported as `invalid-payload` alerts rather than challenged on chain.
- An exact replay of a paid leaf has the same hash, so no on-chain V5 proof exists; it is reported as `breach-unprovable` and `paidLeaf` blocks a second payout.
- Testnet hackathon prototype; not audited for production funds.
