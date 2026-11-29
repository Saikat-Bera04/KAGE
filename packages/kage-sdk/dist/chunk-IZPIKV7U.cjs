'use strict';

var viem = require('viem');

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
var MANDATE_TYPEHASH = viem.keccak256(
  viem.toBytes(
    "KageMandate(bytes32 userKeyHash,bytes32 agentKeyHash,address asset,bytes32 recipientsHash,uint256 perTxCap,uint256 totalCap,uint64 validFrom,uint64 expiresAt)"
  )
);
var REVOCATION_TYPEHASH = viem.keccak256(
  viem.toBytes("KageRevocation(bytes32 mandateId,uint64 revokedAt)")
);
var LEAF_TYPEHASH = viem.keccak256(
  viem.toBytes(
    "KageActionLeaf(bytes32 mandateId,uint64 seq,address recipient,uint256 amount,uint256 spentAfter,bytes32 prevLeafHash,bytes32 taskRef)"
  )
);
var SIGNED_LEAF_TYPEHASH = viem.keccak256(
  viem.toBytes("KageSignedLeaf(bytes32 leafHash,bytes32 agentSigHash)")
);
var BATCH_HEADER_TYPEHASH = viem.keccak256(
  viem.toBytes(
    "KageBatchHeader(uint64 batchNo,bytes32 prevHeaderHash,bytes32 actionRoot,uint32 leafCount,bytes32 ciphertextHash,uint64 submittedAt)"
  )
);
var DOMAIN_TYPEHASH = viem.keccak256(
  viem.toBytes(
    "KageDomain(uint256 chainId,address settlementAddress,bytes32 structHash)"
  )
);
function hashBytes(bytes) {
  return viem.keccak256(bytes);
}
function hashRecipients(recipients) {
  return viem.keccak256(
    viem.encodeAbiParameters([{ type: "address[]" }], [recipients])
  );
}
function encodeMandateStructHash(m) {
  const userKeyHash = hashBytes(m.userKey.bytes);
  const agentKeyHash = hashBytes(m.agentKey.bytes);
  const recipientsHash = hashRecipients(m.recipients);
  return viem.keccak256(
    viem.encodeAbiParameters(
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
  return viem.keccak256(
    viem.encodeAbiParameters(
      [{ type: "bytes32" }, { type: "bytes32" }, { type: "uint64" }],
      [REVOCATION_TYPEHASH, r.mandateId, r.revokedAt]
    )
  );
}
function encodeLeafStructHash(leaf) {
  return viem.keccak256(
    viem.encodeAbiParameters(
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
  return viem.keccak256(
    viem.encodeAbiParameters(
      [{ type: "bytes32" }, { type: "bytes32" }, { type: "bytes32" }],
      [SIGNED_LEAF_TYPEHASH, leafHash, agentSigHash]
    )
  );
}
function encodeBatchHeaderStructHash(header) {
  return viem.keccak256(
    viem.encodeAbiParameters(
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
  return viem.keccak256(
    viem.encodeAbiParameters(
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
  return viem.bytesToHex(bytes);
}
function fromHexBytes(hex) {
  return viem.hexToBytes(hex);
}
function serializeJson(value, space) {
  return JSON.stringify(
    value,
    (_key, v) => {
      if (typeof v === "bigint") {
        return v.toString(10);
      }
      if (v instanceof Uint8Array) {
        return viem.bytesToHex(v);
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
  return viem.hexToBytes(value.startsWith("0x") ? value : `0x${value}`);
}
function assertHex32(value, field) {
  if (typeof value !== "string" || !viem.isHex(value) || value.length !== 66) {
    throw new KageValidationError(`${field} must be a 32-byte hex string`, field);
  }
  return value.toLowerCase();
}
function encodeSignedLeafJson(leaf) {
  return {
    mandateId: leaf.mandateId,
    seq: leaf.seq.toString(10),
    recipient: leaf.recipient,
    amount: leaf.amount.toString(10),
    spentAfter: leaf.spentAfter.toString(10),
    prevLeafHash: leaf.prevLeafHash,
    taskRef: leaf.taskRef,
    agentSig: viem.bytesToHex(leaf.agentSig.bytes),
    hash: leaf.hash
  };
}
function decodeSignedLeaf(raw) {
  if (!raw || typeof raw !== "object") {
    throw new KageValidationError("Leaf must be an object", "leaf");
  }
  const obj = raw;
  const mandateId = assertHex32(obj.mandateId, "mandateId");
  const prevLeafHash = assertHex32(obj.prevLeafHash, "prevLeafHash");
  const taskRef = assertHex32(obj.taskRef, "taskRef");
  const hash = assertHex32(obj.hash, "hash");
  if (typeof obj.recipient !== "string" || !viem.isAddress(obj.recipient)) {
    throw new KageValidationError("Invalid recipient address", "recipient");
  }
  let seq;
  let amount;
  let spentAfter;
  try {
    seq = parseBigIntField(obj.seq);
    amount = parseBigIntField(obj.amount);
    spentAfter = parseBigIntField(obj.spentAfter);
  } catch {
    throw new KageValidationError("seq, amount, and spentAfter must be valid integers", "leaf");
  }
  if (seq <= 0n || amount <= 0n || spentAfter < amount) {
    throw new KageValidationError("Invalid seq/amount/spentAfter bounds", "leaf");
  }
  if (typeof obj.agentSig !== "string" || !viem.isHex(obj.agentSig)) {
    throw new KageValidationError("agentSig must be hex bytes", "agentSig");
  }
  const sigBytes = viem.hexToBytes(obj.agentSig);
  if (sigBytes.length !== ML_DSA_87_SIGNATURE_LENGTH) {
    throw new KageValidationError(
      `agentSig must be ${ML_DSA_87_SIGNATURE_LENGTH} bytes`,
      "agentSig"
    );
  }
  const leaf = {
    mandateId,
    seq,
    recipient: obj.recipient,
    amount,
    spentAfter,
    prevLeafHash,
    taskRef
  };
  const agentSig = { alg: "ML-DSA-87", bytes: sigBytes };
  const expectedHash = encodeSignedLeafHash(leaf, agentSig);
  if (expectedHash.toLowerCase() !== hash.toLowerCase()) {
    throw new KageValidationError("Leaf hash does not match signed leaf contents", "hash");
  }
  return {
    ...leaf,
    agentSig,
    hash: expectedHash
  };
}
function encodeBatchPayload(payload) {
  const json = {
    batchNo: payload.batchNo.toString(10),
    leaves: payload.leaves.map(encodeSignedLeafJson),
    agentKeys: payload.agentKeys
  };
  return new TextEncoder().encode(JSON.stringify(json));
}
function decodeBatchPayload(bytes) {
  let parsed;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new KageValidationError("Batch payload is not valid JSON", "payload");
  }
  if (!parsed || typeof parsed !== "object") {
    throw new KageValidationError("Batch payload must be an object", "payload");
  }
  const obj = parsed;
  if (obj.batchNo === void 0 || !Array.isArray(obj.leaves)) {
    throw new KageValidationError("Batch payload missing batchNo or leaves", "payload");
  }
  const batchNo = parseBigIntField(obj.batchNo);
  const leaves = obj.leaves.map((l) => decodeSignedLeaf(l));
  const agentKeys = {};
  if (obj.agentKeys && typeof obj.agentKeys === "object") {
    for (const [k, v] of Object.entries(obj.agentKeys)) {
      if (typeof v !== "string" || !viem.isHex(v)) {
        throw new KageValidationError(`Invalid agent key for ${k}`, "agentKeys");
      }
      const pkBytes = viem.hexToBytes(v);
      if (pkBytes.length !== ML_DSA_87_PUBLIC_KEY_LENGTH) {
        throw new KageValidationError(
          `Agent key for ${k} must be ${ML_DSA_87_PUBLIC_KEY_LENGTH} bytes`,
          "agentKeys"
        );
      }
      agentKeys[k.toLowerCase()] = { alg: "ML-DSA-87", bytes: pkBytes };
    }
  }
  return { batchNo, leaves, agentKeys };
}
function encodeBatchAad(batchNo, prevHeaderHash) {
  const encoded = viem.encodeAbiParameters(
    [{ type: "uint64" }, { type: "bytes32" }],
    [batchNo, prevHeaderHash]
  );
  return viem.hexToBytes(encoded);
}

exports.BATCH_HEADER_TYPEHASH = BATCH_HEADER_TYPEHASH;
exports.DEFAULT_CHALLENGE_WINDOW_SECONDS = DEFAULT_CHALLENGE_WINDOW_SECONDS;
exports.DIANA_CHAIN_ID = DIANA_CHAIN_ID;
exports.DIANA_COSMOS_CHAIN_ID = DIANA_COSMOS_CHAIN_ID;
exports.DIANA_DEFAULT_EVM_RPC = DIANA_DEFAULT_EVM_RPC;
exports.DIANA_DEFAULT_REST = DIANA_DEFAULT_REST;
exports.DIANA_DEFAULT_RPC = DIANA_DEFAULT_RPC;
exports.DOMAIN_TYPEHASH = DOMAIN_TYPEHASH;
exports.EXPLORER_BASE_URL = EXPLORER_BASE_URL;
exports.KageError = KageError;
exports.KageNetworkError = KageNetworkError;
exports.KageSealError = KageSealError;
exports.KageSignatureError = KageSignatureError;
exports.KageTxError = KageTxError;
exports.KageValidationError = KageValidationError;
exports.LEAF_TYPEHASH = LEAF_TYPEHASH;
exports.MANDATE_TYPEHASH = MANDATE_TYPEHASH;
exports.MAX_MANDATE_RECIPIENTS = MAX_MANDATE_RECIPIENTS;
exports.ML_DSA_87_PUBLIC_KEY_LENGTH = ML_DSA_87_PUBLIC_KEY_LENGTH;
exports.ML_DSA_87_SECRET_KEY_LENGTH = ML_DSA_87_SECRET_KEY_LENGTH;
exports.ML_DSA_87_SIGNATURE_LENGTH = ML_DSA_87_SIGNATURE_LENGTH;
exports.ML_KEM_1024_PUBLIC_KEY_LENGTH = ML_KEM_1024_PUBLIC_KEY_LENGTH;
exports.ML_KEM_1024_SECRET_KEY_LENGTH = ML_KEM_1024_SECRET_KEY_LENGTH;
exports.NotReadyError = NotReadyError;
exports.QORESEA_PURPOSE_BATCH = QORESEA_PURPOSE_BATCH;
exports.QORESEA_PURPOSE_TASK = QORESEA_PURPOSE_TASK;
exports.RECEIPT_CHECK_LABELS = RECEIPT_CHECK_LABELS;
exports.REVOCATION_TYPEHASH = REVOCATION_TYPEHASH;
exports.SDK_VERSION = SDK_VERSION;
exports.SIGNED_LEAF_TYPEHASH = SIGNED_LEAF_TYPEHASH;
exports.VIOLATION_LABELS = VIOLATION_LABELS;
exports.ZERO_ADDRESS = ZERO_ADDRESS;
exports.ZERO_BYTES32 = ZERO_BYTES32;
exports.decodeBatchPayload = decodeBatchPayload;
exports.decodeSignedLeaf = decodeSignedLeaf;
exports.encodeBatchAad = encodeBatchAad;
exports.encodeBatchHeaderStructHash = encodeBatchHeaderStructHash;
exports.encodeBatchPayload = encodeBatchPayload;
exports.encodeLeafStructHash = encodeLeafStructHash;
exports.encodeMandateStructHash = encodeMandateStructHash;
exports.encodeRevocationStructHash = encodeRevocationStructHash;
exports.encodeSignedLeafHash = encodeSignedLeafHash;
exports.encodeSignedLeafJson = encodeSignedLeafJson;
exports.fromHexBytes = fromHexBytes;
exports.hashBytes = hashBytes;
exports.hashRecipients = hashRecipients;
exports.parseBigIntField = parseBigIntField;
exports.parseBytesField = parseBytesField;
exports.serializeJson = serializeJson;
exports.signingDigest = signingDigest;
exports.toHexBytes = toHexBytes;
//# sourceMappingURL=chunk-IZPIKV7U.cjs.map
//# sourceMappingURL=chunk-IZPIKV7U.cjs.map