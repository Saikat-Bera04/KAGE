import {
  ciphertextHash,
  decodeBatchPayload,
  encodeBatchAad,
  KageSealError,
  openEnvelope,
  type Hex,
  type KemSecretKey,
  type PqPublicKey,
  type SignedLeaf,
} from "@kage/sdk";

export type DecryptBatchResult =
  | {
      ok: true;
      leaves: SignedLeaf[];
      agentKeys: Record<string, PqPublicKey>;
    }
  | {
      ok: false;
      reason: "not-member";
    }
  | {
      ok: false;
      reason: "invalid-payload";
      detail: string;
    };

export async function decryptBatchPayload(opts: {
  batchNo: bigint;
  prevHeaderHash: Hex;
  expectedCiphertextHash: Hex;
  ciphertextBytes: Uint8Array;
  kemSecretKey: KemSecretKey;
}): Promise<DecryptBatchResult> {
  const actualHash = ciphertextHash(opts.ciphertextBytes);
  if (actualHash.toLowerCase() !== opts.expectedCiphertextHash.toLowerCase()) {
    return {
      ok: false,
      reason: "invalid-payload",
      detail: `Ciphertext hash mismatch: expected ${opts.expectedCiphertextHash}, got ${actualHash}`,
    };
  }

  const aad = encodeBatchAad(opts.batchNo, opts.prevHeaderHash);
  let plaintext: Uint8Array;
  try {
    plaintext = await openEnvelope(
      opts.ciphertextBytes,
      opts.kemSecretKey,
      aad,
    );
  } catch (err) {
    if (err instanceof KageSealError) {
      return { ok: false, reason: "not-member" };
    }
    return {
      ok: false,
      reason: "not-member",
    };
  }

  try {
    const decoded = decodeBatchPayload(plaintext);
    if (decoded.batchNo !== opts.batchNo) {
      return {
        ok: false,
        reason: "invalid-payload",
        detail: `Payload batchNo ${decoded.batchNo} != header ${opts.batchNo}`,
      };
    }
    return {
      ok: true,
      leaves: decoded.leaves,
      agentKeys: decoded.agentKeys,
    };
  } catch (err) {
    return {
      ok: false,
      reason: "invalid-payload",
      detail: err instanceof Error ? err.message : "Malformed batch payload",
    };
  }
}
