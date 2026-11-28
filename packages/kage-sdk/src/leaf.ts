import { isAddress } from "viem";
import { ZERO_BYTES32 } from "./constants.js";
import {
  encodeLeafStructHash,
  encodeSignedLeafHash,
  signingDigest,
  type SigningDomain,
} from "./encoding.js";
import { KageValidationError } from "./errors.js";
import { hashMandate } from "./mandate.js";
import { sign, verify } from "./pq.js";
import type {
  ActionLeaf,
  Address,
  Hex,
  Mandate,
  PqPublicKey,
  PqSecretKey,
  SignedLeaf,
  SignedMandate,
} from "./types.js";

export interface NextLeafParams {
  recipient: Address;
  amount: bigint;
  taskRef: Hex;
}

export function nextLeaf(
  prev: SignedLeaf | null,
  mandate: Mandate | SignedMandate,
  params: NextLeafParams,
): ActionLeaf {
  if (!isAddress(params.recipient)) {
    throw new KageValidationError(
      `Invalid recipient address: ${params.recipient}`,
      "recipient",
    );
  }
  if (params.amount <= 0n) {
    throw new KageValidationError("amount must be greater than 0", "amount");
  }

  const mandateId = "id" in mandate ? mandate.id : hashMandate(mandate);

  if (prev === null) {
    return {
      mandateId,
      seq: 1n,
      recipient: params.recipient,
      amount: params.amount,
      spentAfter: params.amount,
      prevLeafHash: ZERO_BYTES32,
      taskRef: params.taskRef,
    };
  }

  return {
    mandateId,
    seq: prev.seq + 1n,
    recipient: params.recipient,
    amount: params.amount,
    spentAfter: prev.spentAfter + params.amount,
    prevLeafHash: prev.hash,
    taskRef: params.taskRef,
  };
}

export function hashLeaf(leaf: ActionLeaf): Hex {
  return encodeLeafStructHash(leaf);
}

export async function signLeaf(
  leaf: ActionLeaf,
  agentSecretKey: PqSecretKey | Uint8Array,
  domain?: SigningDomain,
): Promise<SignedLeaf> {
  const structHash = hashLeaf(leaf);
  const digest = signingDigest(structHash, domain);
  const agentSig = sign(digest, agentSecretKey);
  const hash = encodeSignedLeafHash(leaf, agentSig);
  return {
    ...leaf,
    agentSig,
    hash,
  };
}

export function verifyLeafSig(
  leaf: SignedLeaf,
  agentKey: PqPublicKey,
  domain?: SigningDomain,
): boolean {
  const expectedHash = encodeSignedLeafHash(leaf, leaf.agentSig);
  if (expectedHash !== leaf.hash) {
    return false;
  }
  const structHash = hashLeaf(leaf);
  const digest = signingDigest(structHash, domain);
  return verify(digest, leaf.agentSig, agentKey);
}
