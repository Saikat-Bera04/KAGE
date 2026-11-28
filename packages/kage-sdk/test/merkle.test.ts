import { keccak256, toBytes } from "viem";
import { describe, expect, it } from "vitest";
import { buildTree, verifyProof, ZERO_BYTES32 } from "../src/index.js";

const h = (s: string) => keccak256(toBytes(s));

describe("merkle", () => {
  it("handles empty tree", () => {
    const tree = buildTree([]);
    expect(tree.root).toBe(ZERO_BYTES32);
    expect(() => tree.proof(0)).toThrow();
  });

  it("handles single leaf", () => {
    const leaf = h("leaf-1");
    const tree = buildTree([leaf]);
    expect(tree.root).toBe(leaf);
    const proof = tree.proof(0);
    expect(proof).toEqual([]);
    expect(verifyProof(leaf, proof, tree.root)).toBe(true);
  });

  it("verifies proofs for odd number of leaves (3 and 5)", () => {
    for (const count of [3, 4, 5, 7]) {
      const leaves = Array.from({ length: count }, (_, i) => h(`leaf-${i}`));
      const tree = buildTree(leaves);

      for (let i = 0; i < count; i++) {
        const proof = tree.proof(i);
        expect(verifyProof(leaves[i]!, proof, tree.root)).toBe(true);
        expect(verifyProof(h("wrong"), proof, tree.root)).toBe(false);
      }
    }
  });
});
