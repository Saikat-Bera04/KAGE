import {
  bytesToHex,
  encodeAbiParameters,
  hexToBytes,
  isAddress,
  isHex,
  keccak256,
  toBytes,
} from "viem";
import {
  DIANA_CHAIN_ID,
  ML_DSA_87_PUBLIC_KEY_LENGTH,
  ML_DSA_87_SIGNATURE_LENGTH,
  ZERO_ADDRESS,
} from "./constants.js";
import { KageValidationError } from "./errors.js";
import type {
  ActionLeaf,
  Address,
  BatchHeader,
  BatchPayload,
  Hex,
  Mandate,
  PqPublicKey,
  PqSignature,
  Revocation,
  SignedLeaf,
  SignedLeafJSON,
} from "./types.js";

export const MANDATE_TYPEHASH: Hex = keccak256(
  toBytes(
    "KageMandate(bytes32 userKeyHash,bytes32 agentKeyHash,address asset,bytes32 recipientsHash,uint256 perTxCap,uint256 totalCap,uint64 validFrom,uint64 expiresAt)",
  ),
);

export const REVOCATION_TYPEHASH: Hex = keccak256(
  toBytes("KageRevocation(bytes32 mandateId,uint64 revokedAt)"),
);

export const LEAF_TYPEHASH: Hex = keccak256(
  toBytes(
    "KageActionLeaf(bytes32 mandateId,uint64 seq,address recipient,uint256 amount,uint256 spentAfter,bytes32 prevLeafHash,bytes32 taskRef)",
  ),
);

export const SIGNED_LEAF_TYPEHASH: Hex = keccak256(
  toBytes("KageSignedLeaf(bytes32 leafHash,bytes32 agentSigHash)"),
);

export const BATCH_HEADER_TYPEHASH: Hex = keccak256(
  toBytes(
    "KageBatchHeader(uint64 batchNo,bytes32 prevHeaderHash,bytes32 actionRoot,uint32 leafCount,bytes32 ciphertextHash,uint64 submittedAt)",
  ),
);

export const DOMAIN_TYPEHASH: Hex = keccak256(
  toBytes(
    "KageDomain(uint256 chainId,address settlementAddress,bytes32 structHash)",
  ),
);

export interface SigningDomain {
  chainId?: number | bigint;
  settlementAddress?: Address;
}

export function hashBytes(bytes: Uint8Array): Hex {
  return keccak256(bytes);
}

export function hashRecipients(recipients: readonly Address[]): Hex {
  return keccak256(
    encodeAbiParameters([{ type: "address[]" }], [recipients as Address[]]),
  );
}

export function encodeMandateStructHash(m: Mandate): Hex {
  const userKeyHash = hashBytes(m.userKey.bytes);
  const agentKeyHash = hashBytes(m.agentKey.bytes);
  const recipientsHash = hashRecipients(m.recipients);

  return keccak256(
    encodeAbiParameters(
      [
        { type: "bytes32" },
        { type: "bytes32" },
        { type: "bytes32" },
        { type: "address" },
        { type: "bytes32" },
        { type: "uint256" },
        { type: "uint256" },
        { type: "uint64" },
        { type: "uint64" },
      ],
      [
        MANDATE_TYPEHASH,
        userKeyHash,
        agentKeyHash,
        m.asset,
        recipientsHash,
        m.perTxCap,
        m.totalCap,
        m.validFrom,
        m.expiresAt,
      ],
    ),
  );
}

export function encodeRevocationStructHash(r: Revocation): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "bytes32" }, { type: "bytes32" }, { type: "uint64" }],
      [REVOCATION_TYPEHASH, r.mandateId, r.revokedAt],
    ),
  );
}

export function encodeLeafStructHash(leaf: ActionLeaf): Hex {
  return keccak256(
    encodeAbiParameters(
      [
        { type: "bytes32" },
        { type: "bytes32" },
        { type: "uint64" },
        { type: "address" },
        { type: "uint256" },
        { type: "uint256" },
        { type: "bytes32" },
        { type: "bytes32" },
      ],
      [
        LEAF_TYPEHASH,
        leaf.mandateId,
        leaf.seq,
        leaf.recipient,
        leaf.amount,
        leaf.spentAfter,
        leaf.prevLeafHash,
        leaf.taskRef,
      ],
    ),
  );
}

export function encodeSignedLeafHash(
  leaf: ActionLeaf,
  agentSig: PqSignature,
): Hex {
  const leafHash = encodeLeafStructHash(leaf);
  const agentSigHash = hashBytes(agentSig.bytes);
  return keccak256(
    encodeAbiParameters(
      [{ type: "bytes32" }, { type: "bytes32" }, { type: "bytes32" }],
      [SIGNED_LEAF_TYPEHASH, leafHash, agentSigHash],
    ),
  );
}

export function encodeBatchHeaderStructHash(header: BatchHeader): Hex {
  return keccak256(
    encodeAbiParameters(
      [
        { type: "bytes32" },
        { type: "uint64" },
        { type: "bytes32" },
        { type: "bytes32" },
        { type: "uint32" },
        { type: "bytes32" },
        { type: "uint64" },
      ],
      [
        BATCH_HEADER_TYPEHASH,
        header.batchNo,
        header.prevHeaderHash,
        header.actionRoot,
        header.leafCount,
        header.ciphertextHash,
        header.submittedAt,
      ],
    ),
  );
}

export function signingDigest(
  structHash: Hex,
  domain: SigningDomain = {},
): Hex {
  const chainId = BigInt(domain.chainId ?? DIANA_CHAIN_ID);
  const settlementAddress = domain.settlementAddress ?? ZERO_ADDRESS;
  return keccak256(
    encodeAbiParameters(
      [
        { type: "bytes32" },
        { type: "uint256" },
        { type: "address" },
        { type: "bytes32" },
      ],
      [DOMAIN_TYPEHASH, chainId, settlementAddress, structHash],
    ),
  );
}

export function toHexBytes(bytes: Uint8Array): Hex {
  return bytesToHex(bytes);
}

export function fromHexBytes(hex: Hex): Uint8Array {
  return hexToBytes(hex);
}

export function serializeJson(value: unknown, space?: number): string {
  return JSON.stringify(
    value,
    (_key, v) => {
      if (typeof v === "bigint") {
        return v.toString(10);
      }
      if (v instanceof Uint8Array) {
        return bytesToHex(v);
      }
      return v;
    },
    space,
  );
}

export function parseBigIntField(value: string | number | bigint): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") return BigInt(value);
  return BigInt(value);
}

export function parseBytesField(value: string | Uint8Array): Uint8Array {
  if (value instanceof Uint8Array) return value;
  return hexToBytes(value.startsWith("0x") ? (value as Hex) : (`0x${value}` as Hex));
}

function assertHex32(value: unknown, field: string): Hex {
  if (typeof value !== "string" || !isHex(value) || value.length !== 66) {
    throw new KageValidationError(`${field} must be a 32-byte hex string`, field);
  }
  return value.toLowerCase() as Hex;
}

export function encodeSignedLeafJson(leaf: SignedLeaf): SignedLeafJSON {
  return {
    mandateId: leaf.mandateId,
    seq: leaf.seq.toString(10),
    recipient: leaf.recipient,
    amount: leaf.amount.toString(10),
    spentAfter: leaf.spentAfter.toString(10),
    prevLeafHash: leaf.prevLeafHash,
    taskRef: leaf.taskRef,
    agentSig: bytesToHex(leaf.agentSig.bytes),
    hash: leaf.hash,
  };
}

export function decodeSignedLeaf(raw: unknown): SignedLeaf {
  if (!raw || typeof raw !== "object") {
    throw new KageValidationError("Leaf must be an object", "leaf");
  }
  const obj = raw as Record<string, unknown>;
  const mandateId = assertHex32(obj.mandateId, "mandateId");
  const prevLeafHash = assertHex32(obj.prevLeafHash, "prevLeafHash");
  const taskRef = assertHex32(obj.taskRef, "taskRef");
  const hash = assertHex32(obj.hash, "hash");

  if (typeof obj.recipient !== "string" || !isAddress(obj.recipient)) {
    throw new KageValidationError("Invalid recipient address", "recipient");
  }

  let seq: bigint;
  let amount: bigint;
  let spentAfter: bigint;
  try {
    seq = parseBigIntField(obj.seq as string | number | bigint);
    amount = parseBigIntField(obj.amount as string | number | bigint);
    spentAfter = parseBigIntField(obj.spentAfter as string | number | bigint);
  } catch {
    throw new KageValidationError("seq, amount, and spentAfter must be valid integers", "leaf");
  }

  if (seq <= 0n || amount <= 0n || spentAfter < amount) {
    throw new KageValidationError("Invalid seq/amount/spentAfter bounds", "leaf");
  }

  if (typeof obj.agentSig !== "string" || !isHex(obj.agentSig)) {
    throw new KageValidationError("agentSig must be hex bytes", "agentSig");
  }
  const sigBytes = hexToBytes(obj.agentSig as Hex);
  if (sigBytes.length !== ML_DSA_87_SIGNATURE_LENGTH) {
    throw new KageValidationError(
      `agentSig must be ${ML_DSA_87_SIGNATURE_LENGTH} bytes`,
      "agentSig",
    );
  }

  const leaf: ActionLeaf = {
    mandateId,
    seq,
    recipient: obj.recipient as Address,
    amount,
    spentAfter,
    prevLeafHash,
    taskRef,
  };
  const agentSig: PqSignature = { alg: "ML-DSA-87", bytes: sigBytes };
  const expectedHash = encodeSignedLeafHash(leaf, agentSig);
  if (expectedHash.toLowerCase() !== hash.toLowerCase()) {
    throw new KageValidationError("Leaf hash does not match signed leaf contents", "hash");
  }

  return {
    ...leaf,
    agentSig,
    hash: expectedHash,
  };
}

export function encodeBatchPayload(payload: {
  batchNo: bigint;
  leaves: SignedLeaf[];
  agentKeys: Record<string, Hex>;
}): Uint8Array {
  const json: BatchPayload = {
    batchNo: payload.batchNo.toString(10),
    leaves: payload.leaves.map(encodeSignedLeafJson),
    agentKeys: payload.agentKeys,
  };
  return new TextEncoder().encode(JSON.stringify(json));
}

export function decodeBatchPayload(bytes: Uint8Array): {
  batchNo: bigint;
  leaves: SignedLeaf[];
  agentKeys: Record<string, PqPublicKey>;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new KageValidationError("Batch payload is not valid JSON", "payload");
  }
  if (!parsed || typeof parsed !== "object") {
    throw new KageValidationError("Batch payload must be an object", "payload");
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.batchNo === undefined || !Array.isArray(obj.leaves)) {
    throw new KageValidationError("Batch payload missing batchNo or leaves", "payload");
  }
  const batchNo = parseBigIntField(obj.batchNo as string | number | bigint);
  const leaves = obj.leaves.map((l) => decodeSignedLeaf(l));
  const agentKeys: Record<string, PqPublicKey> = {};
  if (obj.agentKeys && typeof obj.agentKeys === "object") {
    for (const [k, v] of Object.entries(obj.agentKeys as Record<string, unknown>)) {
      if (typeof v !== "string" || !isHex(v)) {
        throw new KageValidationError(`Invalid agent key for ${k}`, "agentKeys");
      }
      const pkBytes = hexToBytes(v as Hex);
      if (pkBytes.length !== ML_DSA_87_PUBLIC_KEY_LENGTH) {
        throw new KageValidationError(
          `Agent key for ${k} must be ${ML_DSA_87_PUBLIC_KEY_LENGTH} bytes`,
          "agentKeys",
        );
      }
      agentKeys[k.toLowerCase()] = { alg: "ML-DSA-87", bytes: pkBytes };
    }
  }
  return { batchNo, leaves, agentKeys };
}

export function encodeBatchAad(batchNo: bigint, prevHeaderHash: Hex): Uint8Array {
  const encoded = encodeAbiParameters(
    [{ type: "uint64" }, { type: "bytes32" }],
    [batchNo, prevHeaderHash],
  );
  return hexToBytes(encoded);
}
