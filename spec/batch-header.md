# Batch Header

A batch header commits to 1–64 action leaves and an encrypted ciphertext payload posted by the bonded operator.

## Fields

| Name | Solidity Type | Meaning |
|---|---|---|
| `batchNo` | `uint64` | 1-indexed batch number (`headBatchNo + 1`) |
| `prevHeaderHash` | `bytes32` | `headHeaderHash` (`0x00…00` for batch 1) |
| `actionRoot` | `bytes32` | Sorted-pair Merkle root of the batch's `leafHash` array |
| `leafCount` | `uint32` | Number of leaves in the batch (`1..64`) |
| `ciphertextHash` | `bytes32` | `keccak256(ciphertextBytes)` |
| `submittedAt` | `uint64` | Operator's claimed submission timestamp (unix seconds) |

## Rules

- `batchNo == headBatchNo + 1` and `prevHeaderHash == headHeaderHash`.
- `1 <= leafCount <= 64`.
- `submittedAt` must satisfy `block.timestamp - 300 <= submittedAt <= block.timestamp` at submission.
- `keccak256(ciphertext) == ciphertextHash`.
- Operator signs `digest(headerHash)` with ML-DSA-87, where `headerHash = headerStructHash`.

## Worked Example

See [vectors/header.json](./vectors/header.json).
