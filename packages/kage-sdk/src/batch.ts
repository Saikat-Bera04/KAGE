import { ZERO_BYTES32 } from "./constants.js";
import {
  encodeBatchHeaderStructHash,
  signingDigest,
  type SigningDomain,
} from "./encoding.js";
import { KageValidationError } from "./errors.js";
import { buildTree } from "./merkle.js";
import { sign, verify } from "./pq.js";
import type {
  BatchHeader,
  Hex,
  PqPublicKey,
  PqSecretKey,
  SignedBatch,
  SignedLeaf,
} from "./types.js";

export interface BuildBatchInput {
  batchNo: bigint;
  prevHeaderHash?: Hex;
  leaves: SignedLeaf[];
  ciphertextHash: Hex;
  submittedAt: bigint;
}

export function buildBatch(input: BuildBatchInput): BatchHeader {
  if (input.batchNo <= 0n) {
    throw new KageValidationError("batchNo must be greater than 0", "batchNo");
  }
  if (input.leaves.length === 0) {
    throw new KageValidationError(
      "A batch must contain at least one leaf",
      "leaves",
    );
  }
  if (input.submittedAt <= 0n) {
    throw new KageValidationError(
      "submittedAt must be greater than 0",
      "submittedAt",
    );
  }

  const tree = buildTree(input.leaves.map((l) => l.hash));

  return {
    batchNo: input.batchNo,
    prevHeaderHash: input.prevHeaderHash ?? ZERO_BYTES32,
    actionRoot: tree.root,
    leafCount: input.leaves.length,
    ciphertextHash: input.ciphertextHash,
    submittedAt: input.submittedAt,
  };
}

export function hashHeader(header: BatchHeader): Hex {
  return encodeBatchHeaderStructHash(header);
}

export async function signBatch(
  header: BatchHeader,
  leaves: SignedLeaf[],
  operatorSecretKey: PqSecretKey | Uint8Array,
  domain?: SigningDomain,
): Promise<SignedBatch> {
  const headerHash = hashHeader(header);
  const digest = signingDigest(headerHash, domain);
  const operatorSig = sign(digest, operatorSecretKey);
  return {
    header,
    headerHash,
    operatorSig,
    leaves,
  };
}

export function verifyBatchSig(
  batch: SignedBatch,
  operatorKey: PqPublicKey,
  domain?: SigningDomain,
): boolean {
  const expectedHash = hashHeader(batch.header);
  if (expectedHash !== batch.headerHash) {
    return false;
  }
  const digest = signingDigest(batch.headerHash, domain);
  return verify(digest, batch.operatorSig, operatorKey);
}
