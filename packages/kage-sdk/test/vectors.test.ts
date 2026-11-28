import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildBatch,
  buildMandate,
  buildTree,
  hashHeader,
  hashLeaf,
  hashMandate,
  parseBigIntField,
  parseBytesField,
  verifyProof,
  type Address,
  type Hex,
  type SignedLeaf,
} from "../src/index.js";

const vectorsDir = resolve(import.meta.dirname, "../../../spec/vectors");

interface VectorFile {
  mandate?: {
    userKey: string;
    agentKey: string;
    asset: Address;
    recipients: Address[];
    perTxCap: string;
    totalCap: string;
    validFrom: string;
    expiresAt: string;
    expectedId: Hex;
  };
  leaves?: Array<{
    mandateId: Hex;
    seq: string;
    recipient: Address;
    amount: string;
    spentAfter: string;
    prevLeafHash: Hex;
    taskRef: Hex;
    expectedStructHash: Hex;
    signedHash?: Hex;
    agentSig?: string;
  }>;
  batch?: {
    batchNo: string;
    prevHeaderHash: Hex;
    ciphertextHash: Hex;
    submittedAt: string;
    expectedActionRoot: Hex;
    expectedHeaderHash: Hex;
  };
}

describe("spec/vectors", () => {
  const files = existsSync(vectorsDir)
    ? readdirSync(vectorsDir).filter((f) => f.endsWith(".json"))
    : [];

  if (files.length === 0) {
    it("passes when spec/vectors/*.json is not yet populated", () => {
      expect(files.length).toBe(0);
    });
    return;
  }

  for (const file of files) {
    it(`matches vector ${file} byte for byte`, () => {
      const raw = JSON.parse(
        readFileSync(resolve(vectorsDir, file), "utf8"),
      ) as VectorFile;

      if (raw.mandate) {
        const m = buildMandate({
          userKey: {
            alg: "ML-DSA-87",
            bytes: parseBytesField(raw.mandate.userKey),
          },
          agentKey: {
            alg: "ML-DSA-87",
            bytes: parseBytesField(raw.mandate.agentKey),
          },
          asset: raw.mandate.asset,
          recipients: raw.mandate.recipients,
          perTxCap: parseBigIntField(raw.mandate.perTxCap),
          totalCap: parseBigIntField(raw.mandate.totalCap),
          validFrom: parseBigIntField(raw.mandate.validFrom),
          expiresAt: parseBigIntField(raw.mandate.expiresAt),
        });
        expect(hashMandate(m)).toBe(raw.mandate.expectedId);
      }

      if (raw.leaves) {
        const signedLeaves: SignedLeaf[] = [];
        for (const l of raw.leaves) {
          const leaf = {
            mandateId: l.mandateId,
            seq: parseBigIntField(l.seq),
            recipient: l.recipient,
            amount: parseBigIntField(l.amount),
            spentAfter: parseBigIntField(l.spentAfter),
            prevLeafHash: l.prevLeafHash,
            taskRef: l.taskRef,
          };
          expect(hashLeaf(leaf)).toBe(l.expectedStructHash);
          if (l.signedHash && l.agentSig) {
            signedLeaves.push({
              ...leaf,
              agentSig: {
                alg: "ML-DSA-87",
                bytes: parseBytesField(l.agentSig),
              },
              hash: l.signedHash,
            });
          }
        }

        if (raw.batch && signedLeaves.length > 0) {
          const tree = buildTree(signedLeaves.map((sl) => sl.hash));
          expect(tree.root).toBe(raw.batch.expectedActionRoot);
          for (let i = 0; i < signedLeaves.length; i++) {
            expect(
              verifyProof(signedLeaves[i]!.hash, tree.proof(i), tree.root),
            ).toBe(true);
          }

          const header = buildBatch({
            batchNo: parseBigIntField(raw.batch.batchNo),
            prevHeaderHash: raw.batch.prevHeaderHash,
            leaves: signedLeaves,
            ciphertextHash: raw.batch.ciphertextHash,
            submittedAt: parseBigIntField(raw.batch.submittedAt),
          });
          expect(hashHeader(header)).toBe(raw.batch.expectedHeaderHash);
        }
      }
    });
  }
});
