import { concatHex, keccak256 } from "viem";
import { ZERO_BYTES32 } from "./constants.js";
import { KageValidationError } from "./errors.js";
import type { Hex } from "./types.js";

export function hashPair(a: Hex, b: Hex): Hex {
  return a.toLowerCase() <= b.toLowerCase()
    ? keccak256(concatHex([a, b]))
    : keccak256(concatHex([b, a]));
}

export interface MerkleTree {
  readonly leaves: readonly Hex[];
  readonly root: Hex;
  proof(index: number): Hex[];
}

export function buildTree(leafHashes: readonly Hex[]): MerkleTree {
  if (leafHashes.length === 0) {
    return {
      leaves: [],
      root: ZERO_BYTES32,
      proof() {
        throw new KageValidationError("Cannot build proof for empty tree", "index");
      },
    };
  }

  const levels: Hex[][] = [leafHashes.map((h) => h.toLowerCase() as Hex)];

  while (levels[levels.length - 1]!.length > 1) {
    const current = levels[levels.length - 1]!;
    const next: Hex[] = [];
    for (let i = 0; i < current.length; i += 2) {
      const left = current[i]!;
      const right = current[i + 1];
      if (right === undefined) {
        // Odd node: carry it up unchanged
        next.push(left);
      } else {
        next.push(hashPair(left, right));
      }
    }
    levels.push(next);
  }

  const root = levels[levels.length - 1]![0]!;

  return {
    leaves: [...leafHashes],
    root,
    proof(index: number): Hex[] {
      if (index < 0 || index >= leafHashes.length || !Number.isInteger(index)) {
        throw new KageValidationError(
          `Leaf index ${index} out of bounds (0..${leafHashes.length - 1})`,
          "index",
        );
      }
      const siblings: Hex[] = [];
      let idx = index;
      for (let level = 0; level < levels.length - 1; level++) {
        const layer = levels[level]!;
        const isRight = idx % 2 === 1;
        const siblingIdx = isRight ? idx - 1 : idx + 1;
        if (siblingIdx < layer.length) {
          siblings.push(layer[siblingIdx]!);
        }
        idx = Math.floor(idx / 2);
      }
      return siblings;
    },
  };
}

export function verifyProof(
  leafHash: Hex,
  proof: readonly Hex[],
  root: Hex,
): boolean {
  let computed = leafHash.toLowerCase() as Hex;
  for (const sibling of proof) {
    computed = hashPair(computed, sibling);
  }
  return computed.toLowerCase() === root.toLowerCase();
}
