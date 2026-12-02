# Action Leaf

An action leaf represents a single payment authorized by the AI agent under a registered mandate.

## Fields

| Name | Solidity Type | Meaning |
|---|---|---|
| `mandateId` | `bytes32` | `mandateStructHash` of the governing mandate |
| `seq` | `uint64` | 1-indexed sequence number per mandate |
| `recipient` | `address` | Payment recipient (must be in `mandate.recipients`) |
| `amount` | `uint256` | Payment amount in `asset` base units |
| `spentAfter` | `uint256` | Cumulative spent under this mandate after this leaf |
| `prevLeafHash` | `bytes32` | `leafHash` of `seq - 1` (`0x00…00` for `seq == 1`) |
| `taskRef` | `bytes32` | Hash reference to the sealed task |

## Rules

- `seq` starts at `1` and increments by exactly `1` per mandate across all batches.
- For `seq == 1`: `prevLeafHash == bytes32(0)` and `spentAfter == amount`.
- For `seq > 1`: `prevLeafHash` equals the `leafHash` of `seq - 1` for the same `mandateId`, and `spentAfter == prev.spentAfter + amount`.
- The agent signs `digest(leafStructHash)` with ML-DSA-87; `leafHash = keccak256(abi.encode(leafStructHash, keccak256(agentSig)))`.

## Worked Example

See [vectors/leaves.json](./vectors/leaves.json).
