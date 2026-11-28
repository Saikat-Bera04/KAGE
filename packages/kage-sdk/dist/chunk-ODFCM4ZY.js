import { keccak256, toBytes, encodeAbiParameters, bytesToHex, hexToBytes } from 'viem';

// src/constants.ts
var SDK_VERSION = "0.1.0";
var DIANA_CHAIN_ID = 9800;
var DIANA_COSMOS_CHAIN_ID = "qorechain-diana";
var DIANA_DEFAULT_EVM_RPC = "https://evm-testnet.qore.host";
var DIANA_DEFAULT_REST = "https://api-testnet.qore.host";
var DIANA_DEFAULT_RPC = "https://rpc-testnet.qore.host";
var EXPLORER_BASE_URL = "https://explore.qore.network";
var ML_DSA_87_PUBLIC_KEY_LENGTH = 2592;
var ML_DSA_87_SECRET_KEY_LENGTH = 4896;
var ML_DSA_87_SIGNATURE_LENGTH = 4627;
var ML_KEM_1024_PUBLIC_KEY_LENGTH = 1568;
var ML_KEM_1024_SECRET_KEY_LENGTH = 3168;
var ZERO_BYTES32 = "0x0000000000000000000000000000000000000000000000000000000000000000";
var ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
var MAX_MANDATE_RECIPIENTS = 8;
var DEFAULT_CHALLENGE_WINDOW_SECONDS = 3600n;
var QORESEA_PURPOSE_BATCH = "kage-batch-v1";
var QORESEA_PURPOSE_TASK = "kage-task-v1";
var VIOLATION_LABELS = {
  V1: "Invalid agent ML-DSA-87 signature",
  V2: "Recipient not permitted by mandate",
  V3: "Amount exceeds per-transaction cap",
  V4: "Cumulative spent exceeds total cap",
  V5: "Broken leaf sequence or hash chain",
  V6: "Mandate expired, not yet valid, or revoked"
};
var RECEIPT_CHECK_LABELS = [
  "Mandate signature verified",
  "Batch signature verified",
  "Actions included in batch",
  "Ciphertext hash matches",
  "Challenge window closed clean",
  "Batch final",
  "Withdrawals paid"
];

// src/errors.ts
var KageError = class extends Error {
  code;
  hint;
  constructor(code, message, hint) {
    super(message);
    this.name = "KageError";
    this.code = code;
    this.hint = hint;
  }
};
var KageValidationError = class extends KageError {
  field;
  constructor(message, field, hint) {
    super("VALIDATION_ERROR", message, hint);
    this.name = "KageValidationError";
    this.field = field;
  }
};
var KageSealError = class extends KageError {
  constructor(message, hint) {
    super("SEAL_ERROR", message, hint);
    this.name = "KageSealError";
  }
};
var KageSignatureError = class extends KageError {
  constructor(message, hint) {
    super("SIGNATURE_ERROR", message, hint);
    this.name = "KageSignatureError";
  }
};
var KageTxError = class extends KageError {
  txHash;
  reason;
  constructor(message, opts) {
    super("TX_ERROR", message, opts?.hint);
    this.name = "KageTxError";
    this.txHash = opts?.txHash;
    this.reason = opts?.reason;
  }
};
var KageNetworkError = class extends KageError {
  constructor(message, hint) {
    super("NETWORK_ERROR", message, hint);
    this.name = "KageNetworkError";
  }
};
var NotReadyError = class extends KageError {
  constructor(message, hint) {
    super("NOT_READY", message, hint);
    this.name = "NOT_READY";
  }
};
var MANDATE_TYPEHASH = keccak256(
  toBytes(
    "KageMandate(bytes32 userKeyHash,bytes32 agentKeyHash,address asset,bytes32 recipientsHash,uint256 perTxCap,uint256 totalCap,uint64 validFrom,uint64 expiresAt)"
  )
);
var REVOCATION_TYPEHASH = keccak256(
  toBytes("KageRevocation(bytes32 mandateId,uint64 revokedAt)")
);
var LEAF_TYPEHASH = keccak256(
  toBytes(
    "KageActionLeaf(bytes32 mandateId,uint64 seq,address recipient,uint256 amount,uint256 spentAfter,bytes32 prevLeafHash,bytes32 taskRef)"
  )
);
var SIGNED_LEAF_TYPEHASH = keccak256(
  toBytes("KageSignedLeaf(bytes32 leafHash,bytes32 agentSigHash)")
);
var BATCH_HEADER_TYPEHASH = keccak256(
  toBytes(
    "KageBatchHeader(uint64 batchNo,bytes32 prevHeaderHash,bytes32 actionRoot,uint32 leafCount,bytes32 ciphertextHash,uint64 submittedAt)"
  )
);
var DOMAIN_TYPEHASH = keccak256(
  toBytes(
    "KageDomain(uint256 chainId,address settlementAddress,bytes32 structHash)"
  )
);
function hashBytes(bytes) {
  return keccak256(bytes);
}
function hashRecipients(recipients) {
  return keccak256(
    encodeAbiParameters([{ type: "address[]" }], [recipients])
  );
}
function encodeMandateStructHash(m) {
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
        { type: "uint64" }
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
        m.expiresAt
      ]
    )
  );
}
function encodeRevocationStructHash(r) {
  return keccak256(
    encodeAbiParameters(
      [{ type: "bytes32" }, { type: "bytes32" }, { type: "uint64" }],
      [REVOCATION_TYPEHASH, r.mandateId, r.revokedAt]
    )
  );
}
function encodeLeafStructHash(leaf) {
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
        { type: "bytes32" }
      ],
      [
        LEAF_TYPEHASH,
        leaf.mandateId,
        leaf.seq,
        leaf.recipient,
        leaf.amount,
        leaf.spentAfter,
        leaf.prevLeafHash,
        leaf.taskRef
      ]
    )
  );
}
function encodeSignedLeafHash(leaf, agentSig) {
  const leafHash = encodeLeafStructHash(leaf);
  const agentSigHash = hashBytes(agentSig.bytes);
  return keccak256(
    encodeAbiParameters(
      [{ type: "bytes32" }, { type: "bytes32" }, { type: "bytes32" }],
      [SIGNED_LEAF_TYPEHASH, leafHash, agentSigHash]
    )
  );
}
function encodeBatchHeaderStructHash(header) {
  return keccak256(
    encodeAbiParameters(
      [
        { type: "bytes32" },
        { type: "uint64" },
        { type: "bytes32" },
        { type: "bytes32" },
        { type: "uint32" },
        { type: "bytes32" },
        { type: "uint64" }
      ],
      [
        BATCH_HEADER_TYPEHASH,
        header.batchNo,
        header.prevHeaderHash,
        header.actionRoot,
        header.leafCount,
        header.ciphertextHash,
        header.submittedAt
      ]
    )
  );
}
function signingDigest(structHash, domain = {}) {
  const chainId = BigInt(domain.chainId ?? DIANA_CHAIN_ID);
  const settlementAddress = domain.settlementAddress ?? ZERO_ADDRESS;
  return keccak256(
    encodeAbiParameters(
      [
        { type: "bytes32" },
        { type: "uint256" },
        { type: "address" },
        { type: "bytes32" }
      ],
      [DOMAIN_TYPEHASH, chainId, settlementAddress, structHash]
    )
  );
}
function toHexBytes(bytes) {
  return bytesToHex(bytes);
}
function fromHexBytes(hex) {
  return hexToBytes(hex);
}
function serializeJson(value, space) {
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
    space
  );
}
function parseBigIntField(value) {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") return BigInt(value);
  return BigInt(value);
}
function parseBytesField(value) {
  if (value instanceof Uint8Array) return value;
  return hexToBytes(value.startsWith("0x") ? value : `0x${value}`);
}

export { BATCH_HEADER_TYPEHASH, DEFAULT_CHALLENGE_WINDOW_SECONDS, DIANA_CHAIN_ID, DIANA_COSMOS_CHAIN_ID, DIANA_DEFAULT_EVM_RPC, DIANA_DEFAULT_REST, DIANA_DEFAULT_RPC, DOMAIN_TYPEHASH, EXPLORER_BASE_URL, KageError, KageNetworkError, KageSealError, KageSignatureError, KageTxError, KageValidationError, LEAF_TYPEHASH, MANDATE_TYPEHASH, MAX_MANDATE_RECIPIENTS, ML_DSA_87_PUBLIC_KEY_LENGTH, ML_DSA_87_SECRET_KEY_LENGTH, ML_DSA_87_SIGNATURE_LENGTH, ML_KEM_1024_PUBLIC_KEY_LENGTH, ML_KEM_1024_SECRET_KEY_LENGTH, NotReadyError, QORESEA_PURPOSE_BATCH, QORESEA_PURPOSE_TASK, RECEIPT_CHECK_LABELS, REVOCATION_TYPEHASH, SDK_VERSION, SIGNED_LEAF_TYPEHASH, VIOLATION_LABELS, ZERO_ADDRESS, ZERO_BYTES32, encodeBatchHeaderStructHash, encodeLeafStructHash, encodeMandateStructHash, encodeRevocationStructHash, encodeSignedLeafHash, fromHexBytes, hashBytes, hashRecipients, parseBigIntField, parseBytesField, serializeJson, signingDigest, toHexBytes };
//# sourceMappingURL=chunk-ODFCM4ZY.js.map
//# sourceMappingURL=chunk-ODFCM4ZY.js.map