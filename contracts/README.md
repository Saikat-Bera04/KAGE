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

Real ML-DSA-87 check against QoreChain Diana. A Foundry fork can't do this: the
`pqcVerify` precompile (`0x…0a01`) is native to the QoreChain node, so on a fork it is an
empty account. Call the real node instead:

```bash
npx tsx scripts/gen-pq-fixture.ts          # one real SDK signature → test/fixtures/pq-real.json
F=contracts/test/fixtures/pq-real.json
cast call 0x0000000000000000000000000000000000000a01 "pqcVerify(bytes,bytes,bytes)(bool)" \
  $(jq -r .publicKey $F) $(jq -r .signature $F) $(jq -r .digest $F) --rpc-url https://evm-testnet.qore.host   # true
```

`npm run test:all -- --diana` (stage 9.2) runs this, plus the same check through the deployed `QorePqVerifier`.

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
