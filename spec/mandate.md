# Mandate

A mandate defines the spending rules an AI agent must obey, authorized by the user's ML-DSA-87 signature and funded upfront.

## Fields

| Name | Solidity Type | Meaning |
|---|---|---|
| `userKeyHash` | `bytes32` | `keccak256` of user's 2,592-byte ML-DSA-87 public key |
| `agentKeyHash` | `bytes32` | `keccak256` of agent's 2,592-byte ML-DSA-87 public key |
| `asset` | `address` | ERC-20 token address |
| `recipients` | `address[]` | 1–8 approved recipient addresses |
| `perTxCap` | `uint256` | Maximum amount per single action leaf |
| `totalCap` | `uint256` | Maximum cumulative spend; equals upfront deposit |
| `validFrom` | `uint64` | Unix timestamp (seconds) when mandate becomes active |
| `expiresAt` | `uint64` | Unix timestamp (seconds) when mandate expires |

## Rules

- `1 <= recipients.length <= 8`, no duplicates, no `address(0)`.
- `0 < perTxCap <= totalCap`.
- `validFrom < expiresAt`.
- `registerMandate` pulls exactly `totalCap` of `asset` via `transferFrom`.
- Lifecycle: `registered` → `revoked` (optional, via signed `KageRevoke` with `revokedAt <= block.timestamp`) or `expired` → `reclaimed` (after `max(expiresAt, revokedAt) + challengeWindow + claimPeriod` with no pending batch).

## Worked Example

See [vectors/mandate.json](./vectors/mandate.json).
