# Threat model

Kage lets an AI agent spend from a pool under a signed mandate. The agent is assumed to be fooled sometimes. The question is what still holds when it is.

## Assets

| Asset | Why it matters |
|---|---|
| **Mandate pool** | `totalCap` mUSDC deposited by the user into `KageSettlement` at registration. Only leaves that satisfy the mandate may ever be withdrawn from it. |
| **Operator bond** | ≥ 20 QOR the operator stakes. A proven violation slashes it: half to the challenger, half to the mandate's user. |
| **Task confidentiality** | The user's instructions ("Pay Supplier A 180…") are sealed with ML-KEM-1024 to the agent; batch payloads are sealed to the operator and watchtower. |
| **Receipt integrity** | A `receipt.json` must let anyone re-check, against the chain alone, that a task was signed, batched, unchallenged, final and paid (7 checks). |

## Actors

| Actor | Trust | Holds |
|---|---|---|
| **User** | Trusted for intent | ML-DSA-87 key (signs the mandate), EVM key (deposits) |
| **AI planner** | **Untrusted**: may be prompt-injected | Nothing; returns JSON |
| **Agent signer** | Trusted only for *intent*; signs whatever the plan says | ML-DSA-87 agent key, ML-KEM key for tasks |
| **Operator** | Untrusted for correctness, bonded | ML-DSA-87 batch key, ML-KEM key, EVM key |
| **Watchtower** | Honest-but-optional; anyone may run one | ML-KEM key (member of each batch), EVM key |
| **Outside attacker** | Untrusted | Can send any transaction, read the chain, inject text into tasks |
| **Future quantum attacker** | Untrusted; can break secp256k1/ECDH and harvest ciphertexts today | Recorded traffic |

## Threats

| # | Threat | Mitigation | Enforced in | Tested by |
|---|---|---|---|---|
| T1 | Prompt injection makes the agent pay an address outside the mandate | Recipient must be in `mandate.recipients` (V2). Operator refuses at intake (422 V2); a compromised operator's batch is challenged and the operator slashed | `operator/src/intake.ts` (checkV2), `contracts/src/MandateLib.sol` checkV2, `watchtower/src/inspect.ts` | `Violations.t.sol` test_V2_attackDemo_unapprovedRecipient, `operator/test/e2e.local.test.ts`, `npm run demo:attack` |
| T2 | A single payment above the per-payment cap | `amount ≤ perTxCap` (V3) | intake checkV3, MandateLib.checkV3 | test_V3_exceedsPerTxCap, testFuzz_amountAbovePerTxCapTriggersV3 |
| T3 | Payments that together exceed the budget | Running `spentAfter ≤ totalCap` (V4); the pool holds only `totalCap` (`PoolShort`) | intake checkV4, MandateLib.checkV4, `withdraw` | test_V4_exceedsTotalCap |
| T4 | Leaf not signed by the mandated agent, or signed for another contract or chain | ML-DSA-87 signature over `digest(chainId, settlement, leafStructHash)`, key hash pinned in the mandate (V1) | intake checkV1 with the settlement domain, MandateLib.checkV1 | test_V1_badSignature, `packages/kage-sdk/test/cli-json.test.ts` (domain binding) |
| T5 | Replay, gap, fork or wrong running total in the leaf chain | `seq`/`prevLeafHash`/`spentAfter` chaining (V5) with in-batch and cross-batch partner leaves; exact replays blocked by `paidLeaf` | intake checkV5, MandateLib.checkV5Single/Pair, `watchtower/src/inspect.ts` attachCrossBatchSecond, `withdraw` | test_V5_forkAndCascadeReject, test_V5_badSeqOrSpentAfterLinkedPair, testFuzz_honestLeafChainNeverTriggersV5, `npm run demo:attacks` (replay) |
| T6 | Spending after expiry or revocation | Batch `submittedAt` within `[validFrom, expiresAt]` and before `revokedAt` (V6) | intake checkV6, MandateLib.checkV6 | test_V6_expiredOrRevoked |
| T7 | Operator forges a batch, rewrites history or posts as someone else | ML-DSA-87 operator signature over the header with the bonded key; `prevHeaderHash` must equal the head; only the bonded operator may submit | `KageSettlement.submitBatch` | test_forgedOperatorSigWrongPrevAndCiphertextMismatchRevert, `npm run demo:attacks` |
| T8 | Operator posts a payload that does not match the header | `keccak256(ciphertext) == header.ciphertextHash` on chain; undecryptable or mismatched payloads raise `invalid-payload` | `submitBatch` (CiphertextMismatch), `watchtower/src/decrypt.ts` | test_forgedOperatorSigWrongPrevAndCiphertextMismatchRevert, `npm run demo:attacks` |
| T9 | Double withdrawal, or withdrawal from a pending or rejected batch | `paidLeaf[leafHash]`; batch must be Final; Merkle proof against its root | `KageSettlement.withdraw` | test_doubleWithdrawPendingFinalizeOrderReclaimTiming, `npm run demo:attacks` |
| T10 | A quantum attacker forges classical signatures or decrypts harvested traffic later | Mandates, leaves and batch headers are ML-DSA-87 (FIPS 204), verified on chain by QoreChain's precompile; tasks and payloads are ML-KEM-1024 + AES-256-GCM (FIPS 203) via QoreSeal | `contracts/src/verifiers/QorePqVerifier.sol`, `packages/kage-sdk/src/pq.ts`, `seal.ts` | `packages/kage-sdk/test/pq-codec.test.ts`, `seal.test.ts`, `vectors.test.ts` |

A challenge rejects the offending batch and every later pending batch, resets the head and slashes the operator. Late challenges revert (`WindowClosed`/`NotPending`), and finalization is strictly in order (`EarlierBatchNotFinal`).

## Out of scope

- **Hardware key storage.** Keys are JSON files in `.keys/` (mode 600) or environment variables, not HSMs or secure enclaves.
- **Operator censorship.** An operator can refuse to batch leaves; there is no forced-inclusion path. Users can revoke and later reclaim.
- **Metadata privacy.** Timing, batch sizes, recipients and amounts of settled payments are public (see [LIMITS.md](LIMITS.md)).
- **Audit.** The contracts and services are an unaudited testnet prototype.
