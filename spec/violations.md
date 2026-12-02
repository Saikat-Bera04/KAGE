# Mandate Violation Proofs (V1–V6)

During a Pending batch's challenge window, anyone can prove a violation for one leaf. If the check holds, the batch and every later Pending batch are marked `Rejected`, the head resets to the last batch before `batchNo`, and the operator's bond is slashed (50% to challenger, 50% to the mandate's user).

## Violation Rules

| Code | Violation | Challenge Inputs | On-Chain Check (succeeds if true) |
|---|---|---|---|
| `V1` | Not signed by mandated agent | `leaf`, `agentSig`, `agentKey` | `keccak256(agentKey) == mandate.agentKeyHash` and `!verifier.verify(agentKey, digest(leafStructHash), agentSig)` |
| `V2` | Recipient not approved | `leaf` | `mandate` not registered, or `leaf.recipient` not in `mandate.recipients` |
| `V3` | Payment too large | `leaf` | `leaf.amount > mandate.perTxCap` |
| `V4` | Budget exceeded | `leaf` | `leaf.spentAfter > mandate.totalCap` |
| `V5` | Replay, gap, fork, or wrong running total | `leaf`, and for `seq > 1` a `second` leaf with `batchNo` and `proof` | `seq == 1`: `prevLeafHash != 0` or `spentAfter != amount`. Linked (`leafB.prevLeafHash == hash(leafA)`): `seqB != seqA + 1` or `spentAfterB != spentAfterA + amountB`. Fork: two different leaf hashes with the same `mandateId` and `seq`, both in Pending or Final batches |
| `V6` | Expired or revoked | `leaf` | `header.submittedAt > mandate.expiresAt`, or `revokedAt != 0 && header.submittedAt > revokedAt`, or `header.submittedAt < mandate.validFrom` |

Every challenge must also prove inclusion of `leaf` (and `second` for V5 when `seq > 1`) in its batch's `actionRoot`.

## Worked Example

See [vectors/violations.json](./vectors/violations.json).
