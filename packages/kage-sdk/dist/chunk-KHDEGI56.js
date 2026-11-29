import { keccak256, toBytes, encodeAbiParameters, bytesToHex, hexToBytes, isAddress, isHex } from 'viem';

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
function assertHex32(value, field) {
  if (typeof value !== "string" || !isHex(value) || value.length !== 66) {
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
    agentSig: bytesToHex(leaf.agentSig.bytes),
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
  if (typeof obj.recipient !== "string" || !isAddress(obj.recipient)) {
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
  if (typeof obj.agentSig !== "string" || !isHex(obj.agentSig)) {
    throw new KageValidationError("agentSig must be hex bytes", "agentSig");
  }
  const sigBytes = hexToBytes(obj.agentSig);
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
      if (typeof v !== "string" || !isHex(v)) {
        throw new KageValidationError(`Invalid agent key for ${k}`, "agentKeys");
      }
      const pkBytes = hexToBytes(v);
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
  const encoded = encodeAbiParameters(
    [{ type: "uint64" }, { type: "bytes32" }],
    [batchNo, prevHeaderHash]
  );
  return hexToBytes(encoded);
}

export { BATCH_HEADER_TYPEHASH, DEFAULT_CHALLENGE_WINDOW_SECONDS, DIANA_CHAIN_ID, DIANA_COSMOS_CHAIN_ID, DIANA_DEFAULT_EVM_RPC, DIANA_DEFAULT_REST, DIANA_DEFAULT_RPC, DOMAIN_TYPEHASH, EXPLORER_BASE_URL, KageError, KageNetworkError, KageSealError, KageSignatureError, KageTxError, KageValidationError, LEAF_TYPEHASH, MANDATE_TYPEHASH, MAX_MANDATE_RECIPIENTS, ML_DSA_87_PUBLIC_KEY_LENGTH, ML_DSA_87_SECRET_KEY_LENGTH, ML_DSA_87_SIGNATURE_LENGTH, ML_KEM_1024_PUBLIC_KEY_LENGTH, ML_KEM_1024_SECRET_KEY_LENGTH, NotReadyError, QORESEA_PURPOSE_BATCH, QORESEA_PURPOSE_TASK, RECEIPT_CHECK_LABELS, REVOCATION_TYPEHASH, SDK_VERSION, SIGNED_LEAF_TYPEHASH, VIOLATION_LABELS, ZERO_ADDRESS, ZERO_BYTES32, decodeBatchPayload, decodeSignedLeaf, encodeBatchAad, encodeBatchHeaderStructHash, encodeBatchPayload, encodeLeafStructHash, encodeMandateStructHash, encodeRevocationStructHash, encodeSignedLeafHash, encodeSignedLeafJson, fromHexBytes, hashBytes, hashRecipients, parseBigIntField, parseBytesField, serializeJson, signingDigest, toHexBytes };
//# sourceMappingURL=chunk-KHDEGI56.js.map
//# sourceMappingURL=chunk-KHDEGI56.js.map