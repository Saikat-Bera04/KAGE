# `@kage/sdk`

Shared TypeScript SDK and CLI for **Kage**, a post-quantum rollup on QoreChain Diana (EVM chain ID 9800) where an AI agent's spending mandate is enforced as an on-chain settlement rule. `@kage/sdk` is the single off-chain source of truth for mandate/leaf/batch hashing, Merkle proofs, V1–V6 violation checks, ML-KEM-1024 payload sealing, and 7-step receipt verification—producing byte-identical hashes and verdicts to `KageSettlement`.

## Install & Build

```bash
# From the kage/ workspace root
npm install
npm run build --workspace=@kage/sdk
```

## Quick Start

```ts
import {
  buildBatch,
  buildMandate,
  buildReceipt,
  checkBatch,
  ciphertextHash,
  createKageClient,
  generateKeys,
  nextLeaf,
  sealFor,
  signBatch,
  signLeaf,
  signMandate,
  verifyReceipt,
} from "@kage/sdk";

const user = await generateKeys();
const agent = await generateKeys();
const mandate = await signMandate(
  buildMandate({
    userKey: user.dsa.publicKey,
    agentKey: agent.dsa.publicKey,
    asset: "0x1111111111111111111111111111111111111111",
    recipients: ["0x2222222222222222222222222222222222222222"],
    perTxCap: 100n,
    totalCap: 500n,
    validFrom: 1700000000n,
    expiresAt: 1700086400n,
  }),
  user.dsa.secretKey,
);
const leaf1 = await signLeaf(nextLeaf(null, mandate, { recipient: mandate.recipients[0]!, amount: 50n, taskRef: "0x" + "01".repeat(32) }), agent.dsa.secretKey);
const leaf2 = await signLeaf(nextLeaf(leaf1, mandate, { recipient: mandate.recipients[0]!, amount: 40n, taskRef: "0x" + "02".repeat(32) }), agent.dsa.secretKey);
const env = await sealFor([user.kem.publicKey, agent.kem.publicKey], new TextEncoder().encode("batch"), new Uint8Array());
const batch = await signBatch(buildBatch({ batchNo: 1n, leaves: [leaf1, leaf2], ciphertextHash: ciphertextHash(env), submittedAt: 1700000100n }), [leaf1, leaf2], user.dsa.secretKey);
const violations = checkBatch(batch, new Map([[mandate.id, mandate]]));
// Verify a finalized receipt against KageSettlement:
// const client = createKageClient({ settlementAddress: "0x..." });
// const verified = await verifyReceipt(receipt, client);
```

## `kage` CLI

![Kage CLI Eclipse Intro](docs/intro.gif)

| Command | Description |
|---|---|
| `kage` | Plays the eclipse intro and shows the welcome & environment status box |
| `kage doctor` | Checks Node ≥ 20, RPC, chain ID 9800, QOR balance, PQ key, EVM window, contract |
| `kage keygen [--out keys.json]` | Generates an ML-DSA-87 + ML-KEM-1024 keypair (`0600` permissions) |
| `kage register-key` | Checks/registers your PQ key on QoreChain Diana |
| `kage mandate create \| show \| revoke` | Create, inspect, or revoke spending mandates |
| `kage verify <receipt.json>` | Verifies all 7 receipt checks live against Diana |

## Security Notes

- **Never commit key files** (`keys.json`, `.env`, etc.) to version control.
- **ML-KEM-1024 vs AES-256-GCM**: ML-KEM is a key encapsulation mechanism (KEM), not a bulk cipher; it encapsulates a shared secret, while AES-256-GCM performs the authenticated encryption of the payload.
- **Testnet Prototype**: Kage is a QoreChain Diana testnet hackathon prototype and has not been audited for production use.

## Credits

Built with `@qorechain/sdk`, `@qorechain/qoreseal`, and `viem`.
