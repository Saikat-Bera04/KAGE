import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BATCH_HEADER_TYPEHASH,
  buildBatch,
  buildMandate,
  buildTree,
  DOMAIN_TYPEHASH,
  encodeSignedLeafHash,
  hashHeader,
  hashLeaf,
  hashMandate,
  LEAF_TYPEHASH,
  MANDATE_TYPEHASH,
  parseBigIntField,
  parseBytesField,
  REVOKE_TYPEHASH,
  signingDigest,
  verifyProof,
  type Address,
  type Hex,
  type SignedLeaf,
} from "../src/index.js";

const vectorsDir = resolve(import.meta.dirname, "../../../spec/vectors");

function readJson<T>(name: string): T {
  return JSON.parse(readFileSync(resolve(vectorsDir, name), "utf8")) as T;
}

describe("spec/vectors", () => {
  if (!existsSync(resolve(vectorsDir, "domain.json"))) {
    it("skips when spec/vectors/*.json is not generated", () => {
      expect(true).toBe(true);
    });
    return;
  }

  it("matches domain.json type hashes", () => {
    const v = readJson<{
      chainId: number;
      settlement: Address;
      DOMAIN_TYPEHASH: Hex;
      MANDATE_TYPEHASH: Hex;
      LEAF_TYPEHASH: Hex;
      HEADER_TYPEHASH: Hex;
      REVOKE_TYPEHASH: Hex;
    }>("domain.json");

    expect(DOMAIN_TYPEHASH).toBe(v.DOMAIN_TYPEHASH);
    expect(MANDATE_TYPEHASH).toBe(v.MANDATE_TYPEHASH);
    expect(LEAF_TYPEHASH).toBe(v.LEAF_TYPEHASH);
    expect(BATCH_HEADER_TYPEHASH).toBe(v.HEADER_TYPEHASH);
    expect(REVOKE_TYPEHASH).toBe(v.REVOKE_TYPEHASH);
  });

  it("matches mandate.json mandateId and digest byte for byte", () => {
    const d = readJson<{ chainId: number; settlement: Address }>("domain.json");
    const v = readJson<{
      userKey: string;
      agentKey: string;
      asset: Address;
      recipients: Address[];
      perTxCap: string | number;
      totalCap: string | number;
      validFrom: string | number;
      expiresAt: string | number;
      mandateId: Hex;
      digest: Hex;
    }>("mandate.json");

    const m = buildMandate({
      userKey: { alg: "ML-DSA-87", bytes: parseBytesField(v.userKey) },
      agentKey: { alg: "ML-DSA-87", bytes: parseBytesField(v.agentKey) },
      asset: v.asset,
      recipients: v.recipients,
      perTxCap: parseBigIntField(v.perTxCap),
      totalCap: parseBigIntField(v.totalCap),
      validFrom: parseBigIntField(v.validFrom),
      expiresAt: parseBigIntField(v.expiresAt),
    });

    const id = hashMandate(m);
    expect(id).toBe(v.mandateId);
    expect(
      signingDigest(id, { chainId: d.chainId, settlementAddress: d.settlement }),
    ).toBe(v.digest);
  });

  it("matches leaves.json, merkle.json, and header.json byte for byte", () => {
    const d = readJson<{ chainId: number; settlement: Address }>("domain.json");
    const m = readJson<{ recipients: Address[] }>("mandate.json");
    const lv = readJson<{
      mandateId: Hex;
      agentSig: string;
      leaf1StructHash: Hex;
      leaf1Digest: Hex;
      leaf1Hash: Hex;
      leaf2StructHash: Hex;
      leaf2Digest: Hex;
      leaf2Hash: Hex;
    }>("leaves.json");
    const mk = readJson<{
      root1: Hex;
      root2: Hex;
      proof2_0: Hex[];
      root3: Hex;
    }>("merkle.json");
    const hd = readJson<{
      batchNo: number | string;
      prevHeaderHash: Hex;
      actionRoot: Hex;
      leafCount: number;
      ciphertextHash: Hex;
      submittedAt: number | string;
      headerHash: Hex;
      digest: Hex;
    }>("header.json");

    const sig = { alg: "ML-DSA-87" as const, bytes: parseBytesField(lv.agentSig) };
    const domain = { chainId: d.chainId, settlementAddress: d.settlement };

    const { keccak256, toBytes } = require("viem") as typeof import("viem");
    const leaf1 = {
      mandateId: lv.mandateId,
      seq: 1n,
      recipient: m.recipients[0]!,
      amount: 180_000_000n,
      spentAfter: 180_000_000n,
      prevLeafHash:
        "0x0000000000000000000000000000000000000000000000000000000000000000" as Hex,
      taskRef: keccak256(toBytes("task-1")),
    };
    const s1 = hashLeaf(leaf1);
    expect(s1).toBe(lv.leaf1StructHash);
    expect(signingDigest(s1, domain)).toBe(lv.leaf1Digest);
    const h1 = encodeSignedLeafHash(leaf1, sig);
    expect(h1).toBe(lv.leaf1Hash);

    const leaf2 = {
      mandateId: lv.mandateId,
      seq: 2n,
      recipient: m.recipients[1]!,
      amount: 220_000_000n,
      spentAfter: 400_000_000n,
      prevLeafHash: h1,
      taskRef: keccak256(toBytes("task-2")),
    };
    const s2 = hashLeaf(leaf2);
    expect(s2).toBe(lv.leaf2StructHash);
    expect(signingDigest(s2, domain)).toBe(lv.leaf2Digest);
    const h2 = encodeSignedLeafHash(leaf2, sig);
    expect(h2).toBe(lv.leaf2Hash);

    const signedLeaves: SignedLeaf[] = [
      { ...leaf1, agentSig: sig, hash: h1 },
      { ...leaf2, agentSig: sig, hash: h2 },
    ];
    const tree2 = buildTree([h1, h2]);
    expect(tree2.root).toBe(mk.root2);
    expect(tree2.proof(0)).toEqual(mk.proof2_0);
    expect(verifyProof(h1, tree2.proof(0), mk.root2)).toBe(true);

    const header = buildBatch({
      batchNo: parseBigIntField(hd.batchNo),
      prevHeaderHash: hd.prevHeaderHash,
      leaves: signedLeaves,
      ciphertextHash: hd.ciphertextHash,
      submittedAt: parseBigIntField(hd.submittedAt),
    });
    const hdrHash = hashHeader(header);
    expect(hdrHash).toBe(hd.headerHash);
    expect(signingDigest(hdrHash, domain)).toBe(hd.digest);
  });
});
