/**
 * Writes contracts/test/fixtures/pq-real.json: one real ML-DSA-87 signature from @kage/sdk
 * (PQ_MODE=real) over a leaf digest bound to the Diana deployment, for stage 9.2 of
 * `npm run test:all` (real eth_calls to the pqcVerify precompile and QorePqVerifier).
 * Contains a public key, a digest and a signature only.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { keccak256, toBytes, type Address } from "viem";
import { generateKeys, hashLeaf, setPqMode, sign, signingDigest, toHexBytes, ZERO_BYTES32 } from "@kage/sdk";

const ROOT = resolve(import.meta.dirname, "..");
setPqMode("real");

let settlement: Address = "0x000000000000000000000000000000000000dEaD";
try {
  settlement = (JSON.parse(readFileSync(resolve(ROOT, "contracts/deployments/diana.json"), "utf8")) as { kageSettlement: Address }).kageSettlement;
} catch {
  /* domain only needs to be well-formed for the precompile check */
}

async function main(): Promise<void> {
const keys = await generateKeys();
const structHash = hashLeaf({
  mandateId: keccak256(toBytes("kage-fork-fixture")),
  seq: 1n,
  recipient: "0xa11ce00000000000000000000000000000000001",
  amount: 180_000_000n,
  spentAfter: 180_000_000n,
  prevLeafHash: ZERO_BYTES32,
  taskRef: keccak256(toBytes("task-1")),
});
const digest = signingDigest(structHash, { chainId: 9800, settlementAddress: settlement });
const sig = sign(digest, keys.dsa.secretKey);
const out = resolve(ROOT, "contracts/test/fixtures/pq-real.json");
mkdirSync(resolve(out, ".."), { recursive: true });
writeFileSync(
  out,
  JSON.stringify({ publicKey: toHexBytes(keys.dsa.publicKey.bytes), digest, signature: toHexBytes(sig.bytes), settlement }, null, 2) + "\n",
);
process.stdout.write(`wrote ${out}\n`);
}

void main();
