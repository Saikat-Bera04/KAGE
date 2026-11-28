# Receipt

A task receipt bundles the on-chain proofs and transaction hashes for 7 independent verification checks.

## The 7 Checks

1. **Mandate signature verified**: `MandateRegistered` event exists for `mandateId`
2. **Batch signature verified**: `BatchSubmitted` event exists for `batchNo` with matching `headerHash`
3. **Actions included in batch**: every `leafHash` verifies against `actionRoot` using its Merkle proof
4. **Ciphertext hash matches**: `keccak256` of `CiphertextPosted` payload equals `ciphertextHash`
5. **Challenge window closed clean**: no `BatchRejected` for `batchNo`, and `block.timestamp > windowEndsAt`
6. **Batch final**: `batches[batchNo].status == Final`
7. **Withdrawals paid**: `paidLeaf[leafHash] == true` for every leaf, with its `Withdrawn` event

## `receipt.json` Schema

All bytes are `0x`-prefixed hex strings; all integers are decimal strings.

```json
{
  "version": 1,
  "taskRef": "0x...",
  "mandateId": "0x...",
  "batchNo": "1",
  "leafHashes": ["0x..."],
  "proofs": [["0x..."]],
  "txHashes": {
    "mandate": "0x...",
    "batch": "0x...",
    "finalize": "0x...",
    "withdrawals": ["0x..."]
  },
  "checks": [
    { "id": 1, "label": "Mandate signature verified", "ok": true, "txHash": "0x..." }
  ]
}
```
