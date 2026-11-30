# Limits

Kage is a testnet prototype built for Build Before Q-Day. These are its known limits, stated plainly.

**Single operator.** `KageSettlement` has one operator slot. A slashed operator must re-bond before new batches are accepted, and nothing stops the operator from censoring (refusing to batch) a user's leaves. Users can still revoke and, after expiry plus the challenge and claim periods, reclaim unspent funds.

**Recipient list and caps are public on chain.** `registerMandate` stores the recipients, per-payment cap, total cap and expiry in contract storage. Only the *task text* and the batch payload (which leaves were signed, in what order) are sealed.

**Withdrawals are public transfers.** Each paid leaf is an ordinary ERC-20 transfer from the settlement contract with a `Withdrawn(batchNo, leafHash, recipient, amount)` event. Amounts and recipients of settled payments are visible.

**Timing and batch-size metadata leak.** Batch submission times, leaf counts, ciphertext sizes and the mandate a batch draws on can be observed even though payload contents are sealed with ML-KEM-1024.

**A watchtower that is not a member cannot inspect.** The operator seals each batch to itself and to the configured watchtower. A watchtower outside that member set sees only the header and ciphertext hash; it logs "not a member, cannot inspect" and cannot prove violations.

**Invalid payloads are reported but cannot be challenged.** If a posted ciphertext cannot be decrypted, or decodes to leaves that do not match the header's Merkle root, the watchtower raises an `invalid-payload` alert. The contract has no challenge for "unreadable payload" (data availability), so such a batch would still finalize; its leaves cannot be withdrawn without valid Merkle proofs.

**Exact replays are not provable on chain; they are harmless.** Re-including an already-paid leaf gives the same leaf hash, so `checkV5Pair` finds no fork or broken link and the contract accepts no V5 challenge. The watchtower detects it off chain (`breach-unprovable` alert), and `paidLeaf` makes the second withdrawal revert with `AlreadyPaid`, so no funds move twice. Forks and broken links (a different leaf with the same `seq`, a wrong running total) *are* provable, including across batches.

**Expiry and revocation have up to 5 minutes of slack.** V6 compares the batch header's `submittedAt` with the mandate's `validFrom`, `expiresAt` and `revokedAt`. `submitBatch` accepts a `submittedAt` up to 300 s before the block time (clock skew between the operator and the chain), so a compromised operator can back-date a batch by up to 5 minutes and include leaves signed just after a revocation or expiry without it being provable as V6. Found while writing `contracts/test/ViolationEdges.t.sol` (stage 2 of `npm run test:all`).

**A watchtower offline for the whole challenge window cannot help.** If no watchtower inspects a bad batch before its window closes, the batch finalizes and its leaves can be withdrawn; late challenges revert with `WindowClosed`. Run more than one watchtower; anyone can. Stage 7 of `npm run test:all` shows both sides: a watchtower back within the window still challenges, one down for the whole window does not.

**Mock signatures are used only in local tests.** `MockPqVerifier` (local Anvil and the e2e tests, `PQ_MODE=mock`) accepts `sig[0:32] == keccak256(keccak256(pubKey), digest)`. On Diana the contract uses `QorePqVerifier`, which calls QoreChain's ML-DSA-87 precompile, and every service runs with `PQ_MODE=real`.

**QoreX cannot sign the mandate (fallback used).** QoreX on the EVM lane answers `eth_chainId`, `eth_accounts`, `eth_requestAccounts` and `wallet_switchEthereumChain` only. `personal_sign`, typed-data signing and `eth_sendTransaction` are rejected, and neither `@qorechain/qorex-rainbowkit` nor `@qorechain/qoresign` exposes "sign this 32-byte digest with the connected account's ML-DSA-87 key". In live mode the dashboard therefore connects QoreX for the account address only, and replaces "Sign and deposit" with the exact `kage mandate create … --register` command (form values filled in, copy button). The dashboard picks the mandate up from the `MandateRegistered` event once it lands. Revocation is likewise `kage mandate revoke <id> --submit`.

**Task sealing in the browser (no fallback needed; one key-lookup fallback).** `@qorechain/qoreseal` is pure JavaScript, so the dashboard seals task text in the browser with `@kage/sdk`'s `sealTask`; the plain text never leaves the page unsealed. The agent's ML-KEM-1024 key is looked up in the QoreChain KEM registry through a same-origin `/lcd` proxy (the public REST endpoint sends no CORS headers). If the agent's key is not registered, the dashboard seals to the key the agent advertises on `/health` and shows "Sealed in your browser to the agent's advertised ML-KEM key". The demo CLI does the same with `kage task seal --to-keys`. The operator likewise accepts `WATCHTOWER_KEM_KEY_FILE` when the watchtower's key is not in the registry.

**The agent is not a policy engine.** By design it checks only the format of the AI's plan (addresses, positive amounts, ≤ 6 decimals, ≤ 8 actions). It will sign a prompt-injected payment. The operator, contract and watchtower enforce the mandate.

**Testnet prototype, not audited.** No external audit or formal verification has been done. QoreSeal's construction is itself pending external review before 1.0. Do not use with real funds.
