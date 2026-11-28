import {
  bytesToHex,
  encodeAbiParameters,
  hexToBytes,
  keccak256,
  toBytes,
} from "viem";
import { DIANA_CHAIN_ID, ZERO_ADDRESS } from "./constants.js";
import type {
  ActionLeaf,
  Address,
  BatchHeader,
  Hex,
  Mandate,
  PqSignature,
  Revocation,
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
