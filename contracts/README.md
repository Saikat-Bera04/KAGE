# Kage Contracts

Solidity smart contracts for **Kage**, a post-quantum rollup on QoreChain Diana (`chainId = 9800`) where an AI agent's spending mandate is enforced as an on-chain settlement rule.

## Contract Functions (`KageSettlement.sol`)

| Function | Role | Description |
|---|---|---|
| `registerMandate` | User | Validates mandate, verifies ML-DSA-87 signature, pulls `totalCap` deposit |
| `revokeMandate` | Anyone w/ sig | Records signed `KageRevoke` timestamp |
| `bondOperator` | Operator | Deposits `>= 20 QOR` bond and registers ML-DSA-87 operator key |
| `submitBatch` | Operator | Posts `BatchHeader`, verifies operator signature, emits `CiphertextPosted` |
| `challengeViolation` | Anyone | Verifies Merkle proof + V1–V6 check; rejects batch(es) and slashes bond 50/50 |
| `finalize` | Anyone | Finalizes Pending batch after `challengeWindow` (600s) in order |
| `withdraw` | Anyone | Pays leaf recipient after batch is Final |
| `reclaim` | User | Reclaims unspent funds after `max(expiresAt, revokedAt) + challengeWindow + claimPeriod` |

## Testing

```bash
forge build
forge test
forge test --gas-report
forge coverage
```

Fork test against QoreChain Diana:

```bash
DIANA_RPC=https://evm-testnet.qore.host forge test --fork-url $DIANA_RPC --match-contract QoreVerifierFork
```

## Deploying to Diana

1. Ensure the deployer has a registered PQ key and open EVM window (`kage register-key` then `kage doctor`).
2. Copy `.env.example` to `.env` and fill in `DEPLOYER_PRIVATE_KEY` and `DEMO_USER_ADDRESS` (the operator bonds itself with its real ML-DSA-87 key on start-up, `AUTO_BOND=1`).
3. Run:
   ```bash
   forge build && forge test
   forge script script/Deploy.s.sol --rpc-url $DIANA_RPC --broadcast
   forge script script/DemoSeed.s.sol --rpc-url $DIANA_RPC --broadcast
   ```

## Diana Addresses

See [deployments/diana.json](./deployments/diana.json).

## Limits

Single operator slot, public recipient list and caps, testnet prototype, not audited.
