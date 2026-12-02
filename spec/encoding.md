# Encoding

All hashes use `keccak256`. All struct hashes are `keccak256(abi.encode(TYPEHASH, field1, field2, ...))` in the exact field order of the type string.

## Type Strings & Type Hashes

| Name | Type string |
|---|---|
| `DOMAIN_TYPEHASH` | `KageDomain(uint256 chainId,address settlement)` |
| `MANDATE_TYPEHASH` | `KageMandate(bytes32 userKeyHash,bytes32 agentKeyHash,address asset,bytes32 recipientsHash,uint256 perTxCap,uint256 totalCap,uint64 validFrom,uint64 expiresAt)` |
| `LEAF_TYPEHASH` | `KageLeaf(bytes32 mandateId,uint64 seq,address recipient,uint256 amount,uint256 spentAfter,bytes32 prevLeafHash,bytes32 taskRef)` |
| `HEADER_TYPEHASH` | `KageBatchHeader(uint64 batchNo,bytes32 prevHeaderHash,bytes32 actionRoot,uint32 leafCount,bytes32 ciphertextHash,uint64 submittedAt)` |
| `REVOKE_TYPEHASH` | `KageRevoke(bytes32 mandateId,uint64 revokedAt)` |

## Derived Values

| Value | Formula |
|---|---|
| `userKeyHash` | `keccak256(userKeyBytes)` (raw 2,592-byte ML-DSA-87 public key) |
| `agentKeyHash` | `keccak256(agentKeyBytes)` (raw 2,592-byte ML-DSA-87 public key) |
| `recipientsHash` | `keccak256(abi.encode(recipients))` (`address[]` in user order) |
| `mandateId` | `mandateStructHash` |
| `digest(structHash)` | `keccak256(abi.encode(DOMAIN_TYPEHASH, chainId, settlementAddress, structHash))` |
| `leafHash` | `keccak256(abi.encode(leafStructHash, keccak256(agentSig)))` |
| `headerHash` | `headerStructHash` |
| `ciphertextHash` | `keccak256(ciphertextBytes)` |

Every ML-DSA-87 signature signs `digest(structHash)`.

## Merkle Tree

- Leaves are `leafHash` values in batch order (index `0` first).
- Parent node: `keccak256(abi.encodePacked(min(a, b), max(a, b)))` (sorted pair, no direction bits).
- Odd node at a level: carried up unchanged. Single leaf: `root = leafHash`.
- Proof: sibling hashes from leaf to root, skipping levels where the node was carried up.

## Worked Example

See [vectors/domain.json](./vectors/domain.json) and [vectors/merkle.json](./vectors/merkle.json) (chain ID `9800`, settlement `0x000000000000000000000000000000000000dEaD`).
