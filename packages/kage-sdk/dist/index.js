import { ML_DSA_87_PUBLIC_KEY_LENGTH, KageSignatureError, ML_DSA_87_SIGNATURE_LENGTH, ML_DSA_87_SECRET_KEY_LENGTH, fromHexBytes, DIANA_DEFAULT_REST, KageNetworkError, KageValidationError, MAX_MANDATE_RECIPIENTS, encodeMandateStructHash, signingDigest, encodeRevocationStructHash, ZERO_BYTES32, encodeLeafStructHash, encodeSignedLeafHash, encodeBatchHeaderStructHash, KageSealError, ML_KEM_1024_PUBLIC_KEY_LENGTH, QORESEA_PURPOSE_BATCH, DIANA_COSMOS_CHAIN_ID, ML_KEM_1024_SECRET_KEY_LENGTH, QORESEA_PURPOSE_TASK, parseBytesField, DIANA_CHAIN_ID, DIANA_DEFAULT_EVM_RPC, EXPLORER_BASE_URL, toHexBytes, RECEIPT_CHECK_LABELS, KageTxError, NotReadyError } from './chunk-KHDEGI56.js';
export { BATCH_HEADER_TYPEHASH, DEFAULT_CHALLENGE_WINDOW_SECONDS, DIANA_CHAIN_ID, DIANA_COSMOS_CHAIN_ID, DIANA_DEFAULT_EVM_RPC, DIANA_DEFAULT_REST, DIANA_DEFAULT_RPC, DOMAIN_TYPEHASH, EXPLORER_BASE_URL, KageError, KageNetworkError, KageSealError, KageSignatureError, KageTxError, KageValidationError, LEAF_TYPEHASH, MANDATE_TYPEHASH, MAX_MANDATE_RECIPIENTS, ML_DSA_87_PUBLIC_KEY_LENGTH, ML_DSA_87_SECRET_KEY_LENGTH, ML_DSA_87_SIGNATURE_LENGTH, ML_KEM_1024_PUBLIC_KEY_LENGTH, ML_KEM_1024_SECRET_KEY_LENGTH, NotReadyError, QORESEA_PURPOSE_BATCH, QORESEA_PURPOSE_TASK, RECEIPT_CHECK_LABELS, REVOCATION_TYPEHASH, SDK_VERSION, SIGNED_LEAF_TYPEHASH, VIOLATION_LABELS, ZERO_ADDRESS, ZERO_BYTES32, decodeBatchPayload, decodeSignedLeaf, encodeBatchAad, encodeBatchHeaderStructHash, encodeBatchPayload, encodeLeafStructHash, encodeMandateStructHash, encodeRevocationStructHash, encodeSignedLeafHash, encodeSignedLeafJson, fromHexBytes, hashBytes, hashRecipients, parseBigIntField, parseBytesField, serializeJson, signingDigest, toHexBytes } from './chunk-KHDEGI56.js';
import { keccak256, encodeAbiParameters, hexToBytes, isAddress, concatHex, defineChain, createPublicClient, http, createWalletClient, BaseError, ContractFunctionRevertedError, parseEventLogs, decodeFunctionData, formatEther, bytesToHex } from 'viem';
import { qorToEvm, evmToQor, generatePqcKeypair, pqcSign, pqcVerify, fetchPqcStatus, ensurePqcRegistered, fetchEvmWindow, openEvmWindowMsg, fetchKemKey, explorerTxUrl, explorerAddressUrl } from '@qorechain/sdk';
import { isQoreSealError, generateSealKeys, seal, X25519_KEY_LENGTH, ML_KEM_1024_PUBLIC_KEY_LENGTH as ML_KEM_1024_PUBLIC_KEY_LENGTH$1, open } from '@qorechain/qoreseal';

function qoreGenerateDsaKeypair(seed) {
  return generatePqcKeypair(seed);
}
function qoreDsaSign(secretKey, message, opts) {
  return pqcSign(secretKey, message, opts);
}
function qoreDsaVerify(publicKey, message, signature) {
  return pqcVerify(publicKey, message, signature);
}
async function qoreFetchPqcStatus(opts) {
  return fetchPqcStatus(opts);
}
async function qoreFetchEvmWindow(opts) {
  return fetchEvmWindow(opts);
}
async function qoreFetchKemKey(opts) {
  return fetchKemKey(opts);
}
function qoreBuildOpenEvmWindowMsg(params) {
  return openEvmWindowMsg(params);
}
async function qoreEnsurePqcRegistered(txClient, opts) {
  return ensurePqcRegistered(txClient, opts);
}
function qoreToEvmAddress(qorAddress) {
  return qorToEvm(qorAddress);
}
function qoreToQorAddress(evmAddress) {
  return evmToQor(evmAddress);
}
function qoreExplorerTxUrl(baseUrl, txHash) {
  return explorerTxUrl({ explorerUrl: baseUrl }, txHash) ?? `${baseUrl}/tx/${txHash}`;
}
function qoreExplorerAddressUrl(baseUrl, address) {
  return explorerAddressUrl({ explorerUrl: baseUrl }, address) ?? `${baseUrl}/address/${address}`;
}
function qoreSealGenerateKeys() {
  return generateSealKeys();
}
function qoreSealEncrypt(args) {
  return seal({
    chainId: args.chainId,
    purpose: args.purpose,
    recipients: args.recipients,
    plaintext: args.plaintext,
    aad: args.aad,
    mode: "mlkem",
    anonymous: true
  });
}
function qoreSealDecrypt(args) {
  const dummyKeys = {
    seed: new Uint8Array(32),
    mlkemPublicKey: args.mlkemPublicKey ?? new Uint8Array(ML_KEM_1024_PUBLIC_KEY_LENGTH$1),
    mlkemSecretKey: args.mlkemSecretKey,
    x25519PublicKey: new Uint8Array(X25519_KEY_LENGTH),
    x25519SecretKey: new Uint8Array(X25519_KEY_LENGTH)
  };
  return open({
    chainId: args.chainId,
    purpose: args.purpose,
    envelope: args.envelope,
    keys: dummyKeys,
    aad: args.aad
  });
}

// src/pq.ts
var configuredPqMode;
function setPqMode(mode) {
  configuredPqMode = mode;
}
function getPqMode() {
  if (configuredPqMode) return configuredPqMode;
  if (typeof process !== "undefined" && process.env?.PQ_MODE === "mock") {
    return "mock";
  }
  return "real";
}
function toDigestHex(digest) {
  const bytes = typeof digest === "string" ? fromHexBytes(digest) : digest;
  if (bytes.length !== 32) {
    throw new KageSignatureError(
      `Invalid digest length: expected 32 bytes, got ${bytes.length}`
    );
  }
  return typeof digest === "string" ? digest.toLowerCase() : bytesToHex(bytes);
}
function mockSign(digest, publicKey) {
  const pkBytes = publicKey instanceof Uint8Array ? publicKey : publicKey.bytes;
  if (pkBytes.length !== ML_DSA_87_PUBLIC_KEY_LENGTH) {
    throw new KageSignatureError(
      `Invalid ML-DSA-87 public key length for mockSign: expected ${ML_DSA_87_PUBLIC_KEY_LENGTH}, got ${pkBytes.length}`
    );
  }
  const digestHex = toDigestHex(digest);
  const pubKeyHash = keccak256(pkBytes);
  const tag = keccak256(
    encodeAbiParameters(
      [{ type: "bytes32" }, { type: "bytes32" }],
      [pubKeyHash, digestHex]
    )
  );
  const bytes = new Uint8Array(ML_DSA_87_SIGNATURE_LENGTH);
  bytes.set(hexToBytes(tag), 0);
  return {
    alg: "ML-DSA-87",
    bytes
  };
}
function mockVerify(digest, signature, publicKey) {
  const pkBytes = publicKey instanceof Uint8Array ? publicKey : publicKey.bytes;
  const sigBytes = signature instanceof Uint8Array ? signature : signature.bytes;
  if (pkBytes.length !== ML_DSA_87_PUBLIC_KEY_LENGTH || sigBytes.length !== ML_DSA_87_SIGNATURE_LENGTH) {
    return false;
  }
  let digestHex;
  try {
    digestHex = toDigestHex(digest);
  } catch {
    return false;
  }
  const pubKeyHash = keccak256(pkBytes);
  const expectedTag = hexToBytes(
    keccak256(
      encodeAbiParameters(
        [{ type: "bytes32" }, { type: "bytes32" }],
        [pubKeyHash, digestHex]
      )
    )
  );
  for (let i = 0; i < 32; i++) {
    if (sigBytes[i] !== expectedTag[i]) return false;
  }
  for (let i = 32; i < ML_DSA_87_SIGNATURE_LENGTH; i++) {
    if (sigBytes[i] !== 0) return false;
  }
  return true;
}
async function generateKeys() {
  const dsa = qoreGenerateDsaKeypair();
  const kem = qoreSealGenerateKeys();
  return {
    dsa: {
      publicKey: { alg: "ML-DSA-87", bytes: dsa.publicKey },
      secretKey: {
        alg: "ML-DSA-87",
        bytes: dsa.secretKey,
        publicKey: dsa.publicKey
      }
    },
    kem: {
      publicKey: { alg: "ML-KEM-1024", bytes: kem.mlkemPublicKey },
      secretKey: {
        alg: "ML-KEM-1024",
        bytes: kem.mlkemSecretKey,
        publicKey: kem.mlkemPublicKey
      }
    }
  };
}
function sign(digest, secretKey, opts) {
  const mode = opts?.mode ?? getPqMode();
  if (mode === "mock") {
    const pubKey = opts?.publicKey ?? (secretKey instanceof Uint8Array ? void 0 : secretKey.publicKey);
    if (!pubKey) {
      throw new KageSignatureError(
        "Mock signing requires a publicKey on PqSecretKey or opts.publicKey",
        "Pass a KeyBundle/PqSecretKey from generateKeys() or loadKeyFile()."
      );
    }
    return mockSign(digest, pubKey);
  }
  const skBytes = secretKey instanceof Uint8Array ? secretKey : secretKey.bytes;
  if (skBytes.length !== ML_DSA_87_SECRET_KEY_LENGTH) {
    throw new KageSignatureError(
      `Invalid ML-DSA-87 secret key length: expected ${ML_DSA_87_SECRET_KEY_LENGTH}, got ${skBytes.length}`,
      "Regenerate keys with `kage keygen`."
    );
  }
  const msgBytes = typeof digest === "string" ? fromHexBytes(digest) : digest;
  const sigBytes = qoreDsaSign(skBytes, msgBytes, opts);
  return {
    alg: "ML-DSA-87",
    bytes: sigBytes
  };
}
function verify(digest, signature, publicKey, opts) {
  const mode = opts?.mode ?? getPqMode();
  if (mode === "mock") {
    return mockVerify(digest, signature, publicKey);
  }
  const pkBytes = publicKey instanceof Uint8Array ? publicKey : publicKey.bytes;
  const sigBytes = signature instanceof Uint8Array ? signature : signature.bytes;
  if (pkBytes.length !== ML_DSA_87_PUBLIC_KEY_LENGTH || sigBytes.length !== ML_DSA_87_SIGNATURE_LENGTH) {
    return false;
  }
  const msgBytes = typeof digest === "string" ? fromHexBytes(digest) : digest;
  return qoreDsaVerify(pkBytes, msgBytes, sigBytes);
}
async function keyStatus(address, opts) {
  const rest = opts?.restUrl ?? DIANA_DEFAULT_REST;
  try {
    const status = await qoreFetchPqcStatus({
      rest,
      address,
      fetch: opts?.fetch
    });
    return status.registered ? "registered" : "not-registered";
  } catch (err) {
    throw new KageNetworkError(
      `Failed to check PQ key status for ${address}: ${err instanceof Error ? err.message : String(err)}`,
      "Check your network connection and REST endpoint."
    );
  }
}
async function registerKey(txClient, opts) {
  return qoreEnsurePqcRegistered(txClient, opts);
}
async function getEvmWindowStatus(address, opts) {
  const rest = opts?.restUrl ?? DIANA_DEFAULT_REST;
  try {
    return await qoreFetchEvmWindow({
      rest,
      address,
      fetch: opts?.fetch
    });
  } catch (err) {
    throw new KageNetworkError(
      `Failed to check EVM authorization window for ${address}: ${err instanceof Error ? err.message : String(err)}`,
      "Check your network connection and REST endpoint."
    );
  }
}
async function ensureEvmWindow(opts) {
  const current = await getEvmWindowStatus(opts.address, {
    restUrl: opts.restUrl,
    fetch: opts.fetch
  });
  if (current.found && current.live) {
    return current;
  }
  if (opts.openWindow && opts.windowParams) {
    const msg = qoreBuildOpenEvmWindowMsg(opts.windowParams);
    await opts.openWindow(msg);
    return getEvmWindowStatus(opts.address, {
      restUrl: opts.restUrl,
      fetch: opts.fetch
    });
  }
  return current;
}
function buildMandate(input) {
  if (input.userKey.bytes.length !== ML_DSA_87_PUBLIC_KEY_LENGTH) {
    throw new KageValidationError(
      `userKey must be ${ML_DSA_87_PUBLIC_KEY_LENGTH} bytes`,
      "userKey"
    );
  }
  if (input.agentKey.bytes.length !== ML_DSA_87_PUBLIC_KEY_LENGTH) {
    throw new KageValidationError(
      `agentKey must be ${ML_DSA_87_PUBLIC_KEY_LENGTH} bytes`,
      "agentKey"
    );
  }
  if (!isAddress(input.asset)) {
    throw new KageValidationError("asset must be a valid EVM address", "asset");
  }
  if (input.recipients.length === 0 || input.recipients.length > MAX_MANDATE_RECIPIENTS) {
    throw new KageValidationError(
      `recipients must contain 1 to ${MAX_MANDATE_RECIPIENTS} addresses`,
      "recipients"
    );
  }
  const seen = /* @__PURE__ */ new Set();
  for (const recipient of input.recipients) {
    if (!isAddress(recipient)) {
      throw new KageValidationError(
        `Invalid recipient address: ${recipient}`,
        "recipients"
      );
    }
    const lower = recipient.toLowerCase();
    if (seen.has(lower)) {
      throw new KageValidationError(
        `Duplicate recipient address: ${recipient}`,
        "recipients"
      );
    }
    seen.add(lower);
  }
  if (input.perTxCap <= 0n) {
    throw new KageValidationError("perTxCap must be greater than 0", "perTxCap");
  }
  if (input.totalCap <= 0n) {
    throw new KageValidationError("totalCap must be greater than 0", "totalCap");
  }
  if (input.perTxCap > input.totalCap) {
    throw new KageValidationError(
      "perTxCap cannot exceed totalCap",
      "perTxCap"
    );
  }
  if (input.expiresAt <= input.validFrom) {
    throw new KageValidationError(
      "expiresAt must be greater than validFrom",
      "expiresAt"
    );
  }
  return {
    userKey: input.userKey,
    agentKey: input.agentKey,
    asset: input.asset,
    recipients: [...input.recipients],
    perTxCap: input.perTxCap,
    totalCap: input.totalCap,
    validFrom: input.validFrom,
    expiresAt: input.expiresAt
  };
}
function hashMandate(mandate) {
  return encodeMandateStructHash(mandate);
}
async function signMandate(mandate, userSecretKey, domain) {
  const id = hashMandate(mandate);
  const digest = signingDigest(id, domain);
  const userSig = sign(digest, userSecretKey);
  return {
    ...mandate,
    id,
    userSig
  };
}
async function verifyMandate(signedMandate, domain) {
  const expectedId = hashMandate(signedMandate);
  if (expectedId !== signedMandate.id) {
    return false;
  }
  const digest = signingDigest(signedMandate.id, domain);
  return verify(digest, signedMandate.userSig, signedMandate.userKey);
}
function buildRevocation(mandateId, at) {
  if (at <= 0n) {
    throw new KageValidationError("revokedAt must be greater than 0", "revokedAt");
  }
  return {
    mandateId,
    revokedAt: at
  };
}
async function signRevocation(revocation, userSecretKey, domain) {
  const structHash = encodeRevocationStructHash(revocation);
  const digest = signingDigest(structHash, domain);
  const userSig = sign(digest, userSecretKey);
  return {
    ...revocation,
    userSig
  };
}
async function verifyRevocation(signedRevocation, mandate, domain) {
  const structHash = encodeRevocationStructHash(signedRevocation);
  const digest = signingDigest(structHash, domain);
  return verify(digest, signedRevocation.userSig, mandate.userKey);
}
function nextLeaf(prev, mandate, params) {
  if (!isAddress(params.recipient)) {
    throw new KageValidationError(
      `Invalid recipient address: ${params.recipient}`,
      "recipient"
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
      taskRef: params.taskRef
    };
  }
  return {
    mandateId,
    seq: prev.seq + 1n,
    recipient: params.recipient,
    amount: params.amount,
    spentAfter: prev.spentAfter + params.amount,
    prevLeafHash: prev.hash,
    taskRef: params.taskRef
  };
}
function hashLeaf(leaf) {
  return encodeLeafStructHash(leaf);
}
async function signLeaf(leaf, agentSecretKey, domain) {
  const structHash = hashLeaf(leaf);
  const digest = signingDigest(structHash, domain);
  const agentSig = sign(digest, agentSecretKey);
  const hash = encodeSignedLeafHash(leaf, agentSig);
  return {
    ...leaf,
    agentSig,
    hash
  };
}
function verifyLeafSig(leaf, agentKey, domain) {
  const expectedHash = encodeSignedLeafHash(leaf, leaf.agentSig);
  if (expectedHash !== leaf.hash) {
    return false;
  }
  const structHash = hashLeaf(leaf);
  const digest = signingDigest(structHash, domain);
  return verify(digest, leaf.agentSig, agentKey);
}
function hashPair(a, b) {
  return a.toLowerCase() <= b.toLowerCase() ? keccak256(concatHex([a, b])) : keccak256(concatHex([b, a]));
}
function buildTree(leafHashes) {
  if (leafHashes.length === 0) {
    return {
      leaves: [],
      root: ZERO_BYTES32,
      proof() {
        throw new KageValidationError("Cannot build proof for empty tree", "index");
      }
    };
  }
  const levels = [leafHashes.map((h) => h.toLowerCase())];
  while (levels[levels.length - 1].length > 1) {
    const current = levels[levels.length - 1];
    const next = [];
    for (let i = 0; i < current.length; i += 2) {
      const left = current[i];
      const right = current[i + 1];
      if (right === void 0) {
        next.push(left);
      } else {
        next.push(hashPair(left, right));
      }
    }
    levels.push(next);
  }
  const root = levels[levels.length - 1][0];
  return {
    leaves: [...leafHashes],
    root,
    proof(index) {
      if (index < 0 || index >= leafHashes.length || !Number.isInteger(index)) {
        throw new KageValidationError(
          `Leaf index ${index} out of bounds (0..${leafHashes.length - 1})`,
          "index"
        );
      }
      const siblings = [];
      let idx = index;
      for (let level = 0; level < levels.length - 1; level++) {
        const layer = levels[level];
        const isRight = idx % 2 === 1;
        const siblingIdx = isRight ? idx - 1 : idx + 1;
        if (siblingIdx < layer.length) {
          siblings.push(layer[siblingIdx]);
        }
        idx = Math.floor(idx / 2);
      }
      return siblings;
    }
  };
}
function verifyProof(leafHash, proof, root) {
  let computed = leafHash.toLowerCase();
  for (const sibling of proof) {
    computed = hashPair(computed, sibling);
  }
  return computed.toLowerCase() === root.toLowerCase();
}

// src/batch.ts
function buildBatch(input) {
  if (input.batchNo <= 0n) {
    throw new KageValidationError("batchNo must be greater than 0", "batchNo");
  }
  if (input.leaves.length === 0) {
    throw new KageValidationError(
      "A batch must contain at least one leaf",
      "leaves"
    );
  }
  if (input.submittedAt <= 0n) {
    throw new KageValidationError(
      "submittedAt must be greater than 0",
      "submittedAt"
    );
  }
  const tree = buildTree(input.leaves.map((l) => l.hash));
  return {
    batchNo: input.batchNo,
    prevHeaderHash: input.prevHeaderHash ?? ZERO_BYTES32,
    actionRoot: tree.root,
    leafCount: input.leaves.length,
    ciphertextHash: input.ciphertextHash,
    submittedAt: input.submittedAt
  };
}
function hashHeader(header) {
  return encodeBatchHeaderStructHash(header);
}
async function signBatch(header, leaves, operatorSecretKey, domain) {
  const headerHash = hashHeader(header);
  const digest = signingDigest(headerHash, domain);
  const operatorSig = sign(digest, operatorSecretKey);
  return {
    header,
    headerHash,
    operatorSig,
    leaves
  };
}
function verifyBatchSig(batch, operatorKey, domain) {
  const expectedHash = hashHeader(batch.header);
  if (expectedHash !== batch.headerHash) {
    return false;
  }
  const digest = signingDigest(batch.headerHash, domain);
  return verify(digest, batch.operatorSig, operatorKey);
}

// src/checks.ts
function checkV1(leaf, mandate, domain) {
  return verifyLeafSig(leaf, mandate.agentKey, domain);
}
function checkV2(leaf, mandate) {
  const target = leaf.recipient.toLowerCase();
  return mandate.recipients.some((r) => r.toLowerCase() === target);
}
function checkV3(leaf, mandate) {
  return leaf.amount > 0n && leaf.amount <= mandate.perTxCap;
}
function checkV4(leaf, mandate) {
  return leaf.spentAfter <= mandate.totalCap;
}
function checkV5(prev, leaf) {
  if (prev === null) {
    return leaf.seq === 1n && leaf.spentAfter === leaf.amount && leaf.prevLeafHash.toLowerCase() === ZERO_BYTES32.toLowerCase();
  }
  return leaf.seq === prev.seq + 1n && leaf.spentAfter === prev.spentAfter + leaf.amount && leaf.prevLeafHash.toLowerCase() === prev.hash.toLowerCase();
}
function checkV6(_leaf, mandate, submittedAt, revokedAt) {
  if (submittedAt < mandate.validFrom || submittedAt > mandate.expiresAt) {
    return false;
  }
  if (revokedAt !== void 0 && revokedAt > 0n && submittedAt >= revokedAt) {
    return false;
  }
  return true;
}
function lookupMandate(mandates, mandateId) {
  if (mandates instanceof Map) {
    return mandates.get(mandateId) ?? mandates.get(mandateId.toLowerCase());
  }
  return mandates[mandateId] ?? mandates[mandateId.toLowerCase()];
}
function lookupHistoryLeaf(map, mandateId) {
  if (!map) return null;
  if (map instanceof Map) {
    return map.get(mandateId) ?? map.get(mandateId.toLowerCase()) ?? null;
  }
  return map[mandateId] ?? map[mandateId.toLowerCase()] ?? null;
}
function lookupRevokedAt(map, mandateId) {
  if (!map) return void 0;
  if (map instanceof Map) {
    return map.get(mandateId) ?? map.get(mandateId.toLowerCase());
  }
  return map[mandateId] ?? map[mandateId.toLowerCase()];
}
function checkBatch(batch, mandates, history = {}) {
  const violations = [];
  const lastByMandate = /* @__PURE__ */ new Map();
  for (let i = 0; i < batch.leaves.length; i++) {
    const leaf = batch.leaves[i];
    const mandateKey = leaf.mandateId.toLowerCase();
    const mandate = lookupMandate(mandates, leaf.mandateId);
    if (!mandate) {
      violations.push({
        code: "V1",
        leafIndex: i,
        reason: `Unknown mandate ${leaf.mandateId}`
      });
      continue;
    }
    if (!checkV1(leaf, mandate, history.domain)) {
      violations.push({
        code: "V1",
        leafIndex: i,
        reason: "Invalid agent ML-DSA-87 signature"
      });
    }
    if (!checkV2(leaf, mandate)) {
      violations.push({
        code: "V2",
        leafIndex: i,
        reason: `Recipient ${leaf.recipient} is not in mandate recipients`
      });
    }
    if (!checkV3(leaf, mandate)) {
      violations.push({
        code: "V3",
        leafIndex: i,
        reason: `Amount ${leaf.amount} exceeds perTxCap ${mandate.perTxCap}`
      });
    }
    if (!checkV4(leaf, mandate)) {
      violations.push({
        code: "V4",
        leafIndex: i,
        reason: `spentAfter ${leaf.spentAfter} exceeds totalCap ${mandate.totalCap}`
      });
    }
    const inBatchPrev = lastByMandate.get(mandateKey);
    const prevLeaf = inBatchPrev?.leaf ?? lookupHistoryLeaf(history.lastLeafByMandate, leaf.mandateId);
    if (!checkV5(prevLeaf, leaf)) {
      violations.push({
        code: "V5",
        leafIndex: i,
        secondLeafIndex: inBatchPrev?.index,
        reason: "Broken leaf sequence, spentAfter, or prevLeafHash chain"
      });
    }
    const revokedAt = lookupRevokedAt(history.revokedAtByMandate, leaf.mandateId);
    if (!checkV6(leaf, mandate, batch.header.submittedAt, revokedAt)) {
      violations.push({
        code: "V6",
        leafIndex: i,
        reason: "Mandate expired, not yet valid, or revoked"
      });
    }
    lastByMandate.set(mandateKey, { leaf, index: i });
  }
  return violations;
}
function buildChallenge(violation, batch) {
  const tree = buildTree(batch.leaves.map((l) => l.hash));
  const leaf = batch.leaves[violation.leafIndex];
  if (!leaf) {
    throw new Error(`Leaf index ${violation.leafIndex} not found in batch`);
  }
  const args = {
    batchNo: batch.header.batchNo,
    violationCode: violation.code,
    leafIndex: violation.leafIndex,
    leaf,
    proof: tree.proof(violation.leafIndex)
  };
  if (violation.secondLeafIndex !== void 0) {
    const secondLeaf = batch.leaves[violation.secondLeafIndex];
    if (secondLeaf) {
      args.secondLeafIndex = violation.secondLeafIndex;
      args.secondLeaf = secondLeaf;
      args.secondProof = tree.proof(violation.secondLeafIndex);
    }
  }
  return args;
}
var textEncoder = new TextEncoder();
var textDecoder = new TextDecoder();
async function sealFor(members, plaintext, aad, opts) {
  if (members.length === 0) {
    throw new KageSealError("At least one member KEM public key is required");
  }
  for (const m of members) {
    if (m.bytes.length !== ML_KEM_1024_PUBLIC_KEY_LENGTH) {
      throw new KageSealError(
        `Invalid ML-KEM-1024 public key length: expected ${ML_KEM_1024_PUBLIC_KEY_LENGTH}, got ${m.bytes.length}`
      );
    }
  }
  try {
    const bytes = qoreSealEncrypt({
      chainId: opts?.chainId ?? DIANA_COSMOS_CHAIN_ID,
      purpose: opts?.purpose ?? QORESEA_PURPOSE_BATCH,
      recipients: members.map((m) => ({ mlkemPublicKey: m.bytes })),
      plaintext,
      aad
    });
    return {
      version: 1,
      alg: "ML-KEM-1024+AES-256-GCM",
      bytes
    };
  } catch (err) {
    throw new KageSealError(
      `Failed to seal payload: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}
async function openEnvelope(env, memberSecretKey, aad, opts) {
  const envBytes = env instanceof Uint8Array ? env : env.bytes;
  const skBytes = memberSecretKey instanceof Uint8Array ? memberSecretKey : memberSecretKey.bytes;
  const pkBytes = memberSecretKey instanceof Uint8Array ? void 0 : memberSecretKey.publicKey;
  if (skBytes.length !== ML_KEM_1024_SECRET_KEY_LENGTH) {
    throw new KageSealError(
      `Invalid ML-KEM-1024 secret key length: expected ${ML_KEM_1024_SECRET_KEY_LENGTH}, got ${skBytes.length}`
    );
  }
  try {
    return qoreSealDecrypt({
      chainId: opts?.chainId ?? DIANA_COSMOS_CHAIN_ID,
      purpose: opts?.purpose ?? QORESEA_PURPOSE_BATCH,
      envelope: envBytes,
      mlkemSecretKey: skBytes,
      mlkemPublicKey: pkBytes,
      aad
    });
  } catch (err) {
    if (isQoreSealError(err)) {
      throw new KageSealError(`Cannot open sealed envelope: ${err.message}`);
    }
    throw new KageSealError(
      `Cannot open sealed envelope: ${err instanceof Error ? err.message : String(err)}`
    );
  }
}
async function sealTask(text, agentKemKey, aad = new Uint8Array(0)) {
  return sealFor([agentKemKey], textEncoder.encode(text), aad, {
    purpose: QORESEA_PURPOSE_TASK
  });
}
async function openTask(env, agentKemSecretKey, aad = new Uint8Array(0)) {
  const plain = await openEnvelope(env, agentKemSecretKey, aad, {
    purpose: QORESEA_PURPOSE_TASK
  });
  return textDecoder.decode(plain);
}
function ciphertextHash(env) {
  const bytes = env instanceof Uint8Array ? env : env.bytes;
  return keccak256(bytes);
}
async function fetchKemPublicKey(address, opts) {
  const rest = opts?.restUrl ?? DIANA_DEFAULT_REST;
  try {
    const res = await qoreFetchKemKey({
      rest,
      address,
      fetch: opts?.fetch
    });
    if (!res.found || !res.key) return null;
    const rawKey = res.key;
    let bytes;
    if (rawKey.mlkemPublicKey instanceof Uint8Array) {
      bytes = rawKey.mlkemPublicKey;
    } else if (typeof rawKey.mlkemPublicKey === "string") {
      bytes = parseBytesField(rawKey.mlkemPublicKey);
    } else if (rawKey.publicKey instanceof Uint8Array) {
      bytes = rawKey.publicKey;
    } else if (typeof rawKey.publicKey === "string") {
      bytes = parseBytesField(rawKey.publicKey);
    } else if (typeof rawKey.public_key === "string") {
      bytes = Uint8Array.from(Buffer.from(rawKey.public_key, "base64"));
    }
    if (!bytes || bytes.length !== ML_KEM_1024_PUBLIC_KEY_LENGTH) {
      return null;
    }
    return {
      alg: "ML-KEM-1024",
      bytes
    };
  } catch (err) {
    throw new KageNetworkError(
      `Failed to resolve ML-KEM-1024 key for ${address}: ${err instanceof Error ? err.message : String(err)}`,
      "Check KAGE_REST_URL or register the KEM key via QoreSeal."
    );
  }
}

// src/abi/KageSettlement.ts
var KageSettlementAbi = [
  {
    type: "function",
    name: "challengeWindow",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "registerMandate",
    inputs: [
      {
        name: "mandate",
        type: "tuple",
        components: [
          { name: "userKey", type: "bytes" },
          { name: "agentKey", type: "bytes" },
          { name: "asset", type: "address" },
          { name: "recipients", type: "address[]" },
          { name: "perTxCap", type: "uint256" },
          { name: "totalCap", type: "uint256" },
          { name: "validFrom", type: "uint64" },
          { name: "expiresAt", type: "uint64" }
        ]
      },
      { name: "userSig", type: "bytes" }
    ],
    outputs: [{ name: "mandateId", type: "bytes32" }],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "revokeMandate",
    inputs: [
      { name: "mandateId", type: "bytes32" },
      { name: "revokedAt", type: "uint64" },
      { name: "userSig", type: "bytes" }
    ],
    outputs: [],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "bondOperator",
    inputs: [],
    outputs: [],
    stateMutability: "payable"
  },
  {
    type: "function",
    name: "submitBatch",
    inputs: [
      {
        name: "header",
        type: "tuple",
        components: [
          { name: "batchNo", type: "uint64" },
          { name: "prevHeaderHash", type: "bytes32" },
          { name: "actionRoot", type: "bytes32" },
          { name: "leafCount", type: "uint32" },
          { name: "ciphertextHash", type: "bytes32" },
          { name: "submittedAt", type: "uint64" }
        ]
      },
      { name: "operatorSig", type: "bytes" }
    ],
    outputs: [{ name: "headerHash", type: "bytes32" }],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "challengeViolation",
    inputs: [
      { name: "batchNo", type: "uint64" },
      { name: "violationCode", type: "uint8" },
      { name: "leafIndex", type: "uint32" },
      { name: "leafBytes", type: "bytes" },
      { name: "proof", type: "bytes32[]" },
      { name: "secondLeafBytes", type: "bytes" },
      { name: "secondProof", type: "bytes32[]" }
    ],
    outputs: [],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "finalize",
    inputs: [{ name: "batchNo", type: "uint64" }],
    outputs: [],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "withdraw",
    inputs: [
      { name: "batchNo", type: "uint64" },
      { name: "leafIndex", type: "uint32" },
      { name: "leafBytes", type: "bytes" },
      { name: "proof", type: "bytes32[]" }
    ],
    outputs: [],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "reclaim",
    inputs: [{ name: "mandateId", type: "bytes32" }],
    outputs: [],
    stateMutability: "nonpayable"
  },
  {
    type: "function",
    name: "getMandate",
    inputs: [{ name: "mandateId", type: "bytes32" }],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: [
          { name: "userKey", type: "bytes" },
          { name: "agentKey", type: "bytes" },
          { name: "asset", type: "address" },
          { name: "recipients", type: "address[]" },
          { name: "perTxCap", type: "uint256" },
          { name: "totalCap", type: "uint256" },
          { name: "validFrom", type: "uint64" },
          { name: "expiresAt", type: "uint64" },
          { name: "revokedAt", type: "uint64" },
          { name: "active", type: "bool" }
        ]
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "getBatch",
    inputs: [{ name: "batchNo", type: "uint64" }],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: [
          { name: "batchNo", type: "uint64" },
          { name: "prevHeaderHash", type: "bytes32" },
          { name: "actionRoot", type: "bytes32" },
          { name: "leafCount", type: "uint32" },
          { name: "ciphertextHash", type: "bytes32" },
          { name: "submittedAt", type: "uint64" },
          { name: "headerHash", type: "bytes32" },
          { name: "operator", type: "address" },
          { name: "challenged", type: "bool" },
          { name: "finalized", type: "bool" },
          { name: "challengeDeadline", type: "uint64" }
        ]
      }
    ],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "isLeafPaid",
    inputs: [{ name: "leafHash", type: "bytes32" }],
    outputs: [{ name: "", type: "bool" }],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "latestBatchNo",
    inputs: [],
    outputs: [{ name: "", type: "uint64" }],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "minBond",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view"
  },
  {
    type: "function",
    name: "operatorBond",
    inputs: [{ name: "operator", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view"
  },
  {
    type: "event",
    name: "MandateRegistered",
    inputs: [
      { name: "mandateId", type: "bytes32", indexed: true },
      { name: "asset", type: "address", indexed: true }
    ]
  },
  {
    type: "event",
    name: "MandateRevoked",
    inputs: [
      { name: "mandateId", type: "bytes32", indexed: true },
      { name: "revokedAt", type: "uint64", indexed: false }
    ]
  },
  {
    type: "event",
    name: "OperatorBonded",
    inputs: [
      { name: "operator", type: "address", indexed: true },
      { name: "amount", type: "uint256", indexed: false }
    ]
  },
  {
    type: "event",
    name: "BatchSubmitted",
    inputs: [
      { name: "batchNo", type: "uint64", indexed: true },
      { name: "headerHash", type: "bytes32", indexed: true },
      { name: "actionRoot", type: "bytes32", indexed: false },
      { name: "ciphertextHash", type: "bytes32", indexed: false }
    ]
  },
  {
    type: "event",
    name: "CiphertextPosted",
    inputs: [
      { name: "batchNo", type: "uint64", indexed: true },
      { name: "ciphertextHash", type: "bytes32", indexed: false },
      { name: "ciphertext", type: "bytes", indexed: false }
    ]
  },
  {
    type: "event",
    name: "BatchRejected",
    inputs: [
      { name: "batchNo", type: "uint64", indexed: true },
      { name: "violationCode", type: "uint8", indexed: false },
      { name: "leafIndex", type: "uint32", indexed: false }
    ]
  },
  {
    type: "event",
    name: "BatchChallenged",
    inputs: [
      { name: "batchNo", type: "uint64", indexed: true },
      { name: "violationCode", type: "uint8", indexed: false },
      { name: "leafIndex", type: "uint32", indexed: false }
    ]
  },
  {
    type: "event",
    name: "OperatorSlashed",
    inputs: [
      { name: "operator", type: "address", indexed: true },
      { name: "batchNo", type: "uint64", indexed: true },
      { name: "amount", type: "uint256", indexed: false }
    ]
  },
  {
    type: "event",
    name: "BatchFinalized",
    inputs: [
      { name: "batchNo", type: "uint64", indexed: true },
      { name: "headerHash", type: "bytes32", indexed: true }
    ]
  },
  {
    type: "event",
    name: "Withdrawn",
    inputs: [
      { name: "batchNo", type: "uint64", indexed: true },
      { name: "leafHash", type: "bytes32", indexed: true },
      { name: "recipient", type: "address", indexed: true },
      { name: "amount", type: "uint256", indexed: false }
    ]
  }
];

// src/chain.ts
var SUBMIT_BATCH_WITH_CIPHERTEXT_ABI = [
  {
    type: "function",
    name: "submitBatch",
    inputs: [
      {
        name: "header",
        type: "tuple",
        components: [
          { name: "batchNo", type: "uint64" },
          { name: "prevHeaderHash", type: "bytes32" },
          { name: "actionRoot", type: "bytes32" },
          { name: "leafCount", type: "uint32" },
          { name: "ciphertextHash", type: "bytes32" },
          { name: "submittedAt", type: "uint64" }
        ]
      },
      { name: "operatorKey", type: "bytes" },
      { name: "operatorSig", type: "bytes" },
      { name: "ciphertext", type: "bytes" }
    ],
    outputs: [{ name: "headerHash", type: "bytes32" }],
    stateMutability: "nonpayable"
  }
];
var VIOLATION_CODE_TO_UINT8 = {
  V1: 1,
  V2: 2,
  V3: 3,
  V4: 4,
  V5: 5,
  V6: 6
};
function encodeLeafBytes(leaf) {
  return encodeAbiParameters(
    [
      { type: "bytes32" },
      { type: "uint64" },
      { type: "address" },
      { type: "uint256" },
      { type: "uint256" },
      { type: "bytes32" },
      { type: "bytes32" },
      { type: "bytes" }
    ],
    [
      leaf.mandateId,
      leaf.seq,
      leaf.recipient,
      leaf.amount,
      leaf.spentAfter,
      leaf.prevLeafHash,
      leaf.taskRef,
      toHexBytes(leaf.agentSig.bytes)
    ]
  );
}
function decodeRevertReason(err) {
  if (err instanceof BaseError) {
    const revertErr = err.walk(
      (e) => e instanceof ContractFunctionRevertedError
    );
    if (revertErr instanceof ContractFunctionRevertedError) {
      return revertErr.data?.errorName ?? revertErr.shortMessage;
    }
    return err.shortMessage;
  }
  return err instanceof Error ? err.message : String(err);
}
function explorerTx(hash) {
  return qoreExplorerTxUrl(EXPLORER_BASE_URL, hash);
}
function explorerAddress(addr) {
  return qoreExplorerAddressUrl(EXPLORER_BASE_URL, addr);
}
function createKageClient(config) {
  const chainId = config.chainId ?? DIANA_CHAIN_ID;
  const rpcUrl = config.rpcUrl ?? DIANA_DEFAULT_EVM_RPC;
  const settlementAddress = config.settlementAddress;
  const chain = defineChain({
    id: chainId,
    name: "QoreChain Diana",
    nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } },
    blockExplorers: {
      default: { name: "Qore Explorer", url: EXPLORER_BASE_URL }
    }
  });
  const publicClient = createPublicClient({
    chain,
    transport: http(rpcUrl)
  });
  const walletClient = config.account ? createWalletClient({
    account: config.account,
    chain,
    transport: http(rpcUrl)
  }) : null;
  function requireWallet() {
    if (!walletClient || !config.account) {
      throw new NotReadyError(
        "No signer account configured on KageClient",
        "Pass `account` to createKageClient() or provide a key file."
      );
    }
    return { wallet: walletClient, account: config.account };
  }
  async function execWrite(fnName, args, value, txOpts, abiOverride) {
    const { wallet, account } = requireWallet();
    try {
      const { request } = await publicClient.simulateContract({
        address: settlementAddress,
        abi: abiOverride ?? KageSettlementAbi,
        functionName: fnName,
        args,
        account,
        value,
        gasPrice: txOpts?.gasPrice,
        nonce: txOpts?.nonce
      });
      const hash = await wallet.writeContract(request);
      return {
        hash,
        async wait() {
          try {
            const receipt = await publicClient.waitForTransactionReceipt({
              hash
            });
            if (receipt.status === "reverted") {
              throw new KageTxError(`Transaction ${hash} reverted`, {
                txHash: hash,
                reason: "reverted"
              });
            }
            return {
              transactionHash: receipt.transactionHash,
              blockNumber: receipt.blockNumber,
              status: receipt.status
            };
          } catch (err) {
            if (err instanceof KageTxError) throw err;
            throw new KageTxError(
              `Transaction ${hash} failed: ${decodeRevertReason(err)}`,
              { txHash: hash, reason: decodeRevertReason(err) }
            );
          }
        }
      };
    } catch (err) {
      if (err instanceof KageTxError) throw err;
      throw new KageTxError(
        `Contract call ${fnName} failed: ${decodeRevertReason(err)}`,
        { reason: decodeRevertReason(err) }
      );
    }
  }
  return {
    chainId,
    rpcUrl,
    settlementAddress,
    publicClient,
    async getMandate(mandateId) {
      const res = await publicClient.readContract({
        address: settlementAddress,
        abi: KageSettlementAbi,
        functionName: "getMandate",
        args: [mandateId]
      });
      return res;
    },
    async getBatch(batchNo) {
      const res = await publicClient.readContract({
        address: settlementAddress,
        abi: KageSettlementAbi,
        functionName: "getBatch",
        args: [batchNo]
      });
      return res;
    },
    async isLeafPaid(leafHash) {
      return publicClient.readContract({
        address: settlementAddress,
        abi: KageSettlementAbi,
        functionName: "isLeafPaid",
        args: [leafHash]
      });
    },
    async challengeWindow() {
      return publicClient.readContract({
        address: settlementAddress,
        abi: KageSettlementAbi,
        functionName: "challengeWindow"
      });
    },
    async getHead() {
      try {
        const latest = await publicClient.readContract({
          address: settlementAddress,
          abi: KageSettlementAbi,
          functionName: "latestBatchNo"
        });
        if (latest === 0n) {
          return { batchNo: 0n, headerHash: ZERO_BYTES32 };
        }
        const b = await this.getBatch(latest);
        return { batchNo: b.batchNo, headerHash: b.headerHash };
      } catch {
        const latestBlock = await publicClient.getBlockNumber();
        const logs = await publicClient.getLogs({
          address: settlementAddress,
          fromBlock: 0n,
          toBlock: latestBlock
        });
        const parsed = parseEventLogs({
          abi: KageSettlementAbi,
          logs
        });
        let maxNo = 0n;
        let maxHash = ZERO_BYTES32;
        for (const ev of parsed) {
          if (ev.eventName === "BatchSubmitted" && ev.args.batchNo > maxNo) {
            maxNo = ev.args.batchNo;
            maxHash = ev.args.headerHash;
          }
        }
        return { batchNo: maxNo, headerHash: maxHash };
      }
    },
    async getOperatorBond(operator) {
      let minBond = 20n * 10n ** 18n;
      try {
        minBond = await publicClient.readContract({
          address: settlementAddress,
          abi: KageSettlementAbi,
          functionName: "minBond"
        });
      } catch {
      }
      try {
        const bond = await publicClient.readContract({
          address: settlementAddress,
          abi: KageSettlementAbi,
          functionName: "operatorBond",
          args: [operator]
        });
        return { bond, minBond };
      } catch {
        return { bond: 0n, minBond };
      }
    },
    async getBatchCiphertext(batchNo, opts) {
      const toBlock = opts?.toBlock ?? await publicClient.getBlockNumber();
      const fromBlock = opts?.fromBlock ?? 0n;
      const logs = await publicClient.getLogs({
        address: settlementAddress,
        fromBlock,
        toBlock
      });
      const parsed = parseEventLogs({
        abi: KageSettlementAbi,
        logs
      });
      for (const ev of parsed) {
        if (ev.eventName === "CiphertextPosted" && ev.args.batchNo === batchNo) {
          return parseBytesField(ev.args.ciphertext);
        }
      }
      for (const ev of parsed) {
        if (ev.eventName === "BatchSubmitted" && ev.args.batchNo === batchNo && ev.transactionHash) {
          const tx = await publicClient.getTransaction({
            hash: ev.transactionHash
          });
          try {
            const decoded = decodeFunctionData({
              abi: SUBMIT_BATCH_WITH_CIPHERTEXT_ABI,
              data: tx.input
            });
            if (decoded.functionName === "submitBatch") {
              const ct = decoded.args[3];
              return parseBytesField(ct);
            }
          } catch {
          }
        }
      }
      return null;
    },
    async scanEvents(opts) {
      const endBlock = opts.toBlock ?? await publicClient.getBlockNumber();
      const chunkSize = opts.chunkSize ?? 2000n;
      const out = [];
      if (opts.fromBlock > endBlock) {
        return out;
      }
      for (let start = opts.fromBlock; start <= endBlock; start += chunkSize) {
        const stop = start + chunkSize - 1n < endBlock ? start + chunkSize - 1n : endBlock;
        const logs = await publicClient.getLogs({
          address: settlementAddress,
          fromBlock: start,
          toBlock: stop
        });
        const parsed = parseEventLogs({
          abi: KageSettlementAbi,
          logs
        });
        for (const ev of parsed) {
          const base = {
            blockNumber: ev.blockNumber ?? 0n,
            logIndex: Number(ev.logIndex ?? 0),
            txHash: ev.transactionHash ?? ZERO_BYTES32
          };
          if (ev.eventName === "MandateRegistered") {
            out.push({
              ...base,
              eventName: "MandateRegistered",
              mandateId: ev.args.mandateId,
              asset: ev.args.asset
            });
          } else if (ev.eventName === "MandateRevoked") {
            out.push({
              ...base,
              eventName: "MandateRevoked",
              mandateId: ev.args.mandateId,
              revokedAt: ev.args.revokedAt
            });
          } else if (ev.eventName === "OperatorBonded") {
            out.push({
              ...base,
              eventName: "OperatorBonded",
              operator: ev.args.operator,
              amount: ev.args.amount
            });
          } else if (ev.eventName === "BatchSubmitted") {
            out.push({
              ...base,
              eventName: "BatchSubmitted",
              batchNo: ev.args.batchNo,
              headerHash: ev.args.headerHash,
              actionRoot: ev.args.actionRoot,
              ciphertextHash: ev.args.ciphertextHash
            });
          } else if (ev.eventName === "CiphertextPosted") {
            out.push({
              ...base,
              eventName: "CiphertextPosted",
              batchNo: ev.args.batchNo,
              ciphertextHash: ev.args.ciphertextHash,
              ciphertext: ev.args.ciphertext
            });
          } else if (ev.eventName === "BatchRejected" || ev.eventName === "BatchChallenged") {
            out.push({
              ...base,
              eventName: ev.eventName,
              batchNo: ev.args.batchNo,
              violationCode: ev.args.violationCode,
              leafIndex: ev.args.leafIndex
            });
          } else if (ev.eventName === "OperatorSlashed") {
            out.push({
              ...base,
              eventName: "OperatorSlashed",
              operator: ev.args.operator,
              batchNo: ev.args.batchNo,
              amount: ev.args.amount
            });
          } else if (ev.eventName === "BatchFinalized") {
            out.push({
              ...base,
              eventName: "BatchFinalized",
              batchNo: ev.args.batchNo,
              headerHash: ev.args.headerHash
            });
          } else if (ev.eventName === "Withdrawn") {
            out.push({
              ...base,
              eventName: "Withdrawn",
              batchNo: ev.args.batchNo,
              leafHash: ev.args.leafHash,
              recipient: ev.args.recipient,
              amount: ev.args.amount
            });
          }
        }
      }
      out.sort((a, b) => {
        if (a.blockNumber !== b.blockNumber) {
          return a.blockNumber < b.blockNumber ? -1 : 1;
        }
        return a.logIndex - b.logIndex;
      });
      return out;
    },
    async dryRunChallenge(args) {
      try {
        await publicClient.simulateContract({
          address: settlementAddress,
          abi: KageSettlementAbi,
          functionName: "challengeViolation",
          args: [
            args.batchNo,
            VIOLATION_CODE_TO_UINT8[args.violationCode],
            args.leafIndex,
            encodeLeafBytes(args.leaf),
            args.proof,
            args.secondLeaf ? encodeLeafBytes(args.secondLeaf) : "0x",
            args.secondProof ?? []
          ],
          account: config.account
        });
        return { ok: true };
      } catch (err) {
        let errorName;
        if (err instanceof BaseError) {
          const revertErr = err.walk(
            (e) => e instanceof ContractFunctionRevertedError
          );
          if (revertErr instanceof ContractFunctionRevertedError) {
            errorName = revertErr.data?.errorName;
          }
        }
        return {
          ok: false,
          errorName,
          reason: decodeRevertReason(err)
        };
      }
    },
    async registerMandate(mandate) {
      return execWrite("registerMandate", [
        {
          userKey: toHexBytes(mandate.userKey.bytes),
          agentKey: toHexBytes(mandate.agentKey.bytes),
          asset: mandate.asset,
          recipients: mandate.recipients,
          perTxCap: mandate.perTxCap,
          totalCap: mandate.totalCap,
          validFrom: mandate.validFrom,
          expiresAt: mandate.expiresAt
        },
        toHexBytes(mandate.userSig.bytes)
      ]);
    },
    async revokeMandate(revocation) {
      return execWrite("revokeMandate", [
        revocation.mandateId,
        revocation.revokedAt,
        toHexBytes(revocation.userSig.bytes)
      ]);
    },
    async bondOperator(amountWei) {
      return execWrite("bondOperator", [], amountWei);
    },
    async submitBatch(batch, opts) {
      const headerArg = {
        batchNo: batch.header.batchNo,
        prevHeaderHash: batch.header.prevHeaderHash,
        actionRoot: batch.header.actionRoot,
        leafCount: batch.header.leafCount,
        ciphertextHash: batch.header.ciphertextHash,
        submittedAt: batch.header.submittedAt
      };
      if (opts?.operatorKey && opts?.ciphertext) {
        try {
          return await execWrite(
            "submitBatch",
            [
              headerArg,
              toHexBytes(opts.operatorKey.bytes),
              toHexBytes(batch.operatorSig.bytes),
              toHexBytes(opts.ciphertext)
            ],
            void 0,
            opts,
            SUBMIT_BATCH_WITH_CIPHERTEXT_ABI
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.includes("does not exist") || msg.includes("unrecognized") || msg.includes("selector")) {
            return execWrite(
              "submitBatch",
              [headerArg, toHexBytes(batch.operatorSig.bytes)],
              void 0,
              opts
            );
          }
          throw err;
        }
      }
      return execWrite(
        "submitBatch",
        [headerArg, toHexBytes(batch.operatorSig.bytes)],
        void 0,
        opts
      );
    },
    async challengeViolation(args, txOpts) {
      return execWrite(
        "challengeViolation",
        [
          args.batchNo,
          VIOLATION_CODE_TO_UINT8[args.violationCode],
          args.leafIndex,
          encodeLeafBytes(args.leaf),
          args.proof,
          args.secondLeaf ? encodeLeafBytes(args.secondLeaf) : "0x",
          args.secondProof ?? []
        ],
        void 0,
        txOpts
      );
    },
    async finalize(batchNo, txOpts) {
      return execWrite("finalize", [batchNo], void 0, txOpts);
    },
    async withdraw(batchNo, leafIndex, leaf, proof, txOpts) {
      return execWrite(
        "withdraw",
        [batchNo, leafIndex, encodeLeafBytes(leaf), proof],
        void 0,
        txOpts
      );
    },
    async reclaim(mandateId) {
      return execWrite("reclaim", [mandateId]);
    },
    watch(callbacks) {
      const unwatchers = [];
      const pollingInterval = callbacks.pollingIntervalMs ?? 4e3;
      if (callbacks.onBatchSubmitted) {
        unwatchers.push(
          publicClient.watchContractEvent({
            address: settlementAddress,
            abi: KageSettlementAbi,
            eventName: "BatchSubmitted",
            pollingInterval,
            onLogs(logs) {
              for (const log of logs) {
                const args = log.args;
                if (args.batchNo !== void 0 && args.headerHash && args.actionRoot && args.ciphertextHash) {
                  callbacks.onBatchSubmitted?.({
                    batchNo: args.batchNo,
                    headerHash: args.headerHash,
                    actionRoot: args.actionRoot,
                    ciphertextHash: args.ciphertextHash,
                    txHash: log.transactionHash
                  });
                }
              }
            }
          })
        );
      }
      if (callbacks.onChallenged) {
        for (const eventName of ["BatchChallenged", "BatchRejected"]) {
          unwatchers.push(
            publicClient.watchContractEvent({
              address: settlementAddress,
              abi: KageSettlementAbi,
              eventName,
              pollingInterval,
              onLogs(logs) {
                for (const log of logs) {
                  const args = log.args;
                  if (args.batchNo !== void 0 && args.violationCode !== void 0 && args.leafIndex !== void 0) {
                    callbacks.onChallenged?.({
                      batchNo: args.batchNo,
                      violationCode: args.violationCode,
                      leafIndex: args.leafIndex,
                      txHash: log.transactionHash
                    });
                  }
                }
              }
            })
          );
        }
      }
      if (callbacks.onSlashed) {
        unwatchers.push(
          publicClient.watchContractEvent({
            address: settlementAddress,
            abi: KageSettlementAbi,
            eventName: "OperatorSlashed",
            pollingInterval,
            onLogs(logs) {
              for (const log of logs) {
                const args = log.args;
                if (args.operator && args.batchNo !== void 0 && args.amount !== void 0) {
                  callbacks.onSlashed?.({
                    operator: args.operator,
                    batchNo: args.batchNo,
                    amount: args.amount,
                    txHash: log.transactionHash
                  });
                }
              }
            }
          })
        );
      }
      if (callbacks.onFinalized) {
        unwatchers.push(
          publicClient.watchContractEvent({
            address: settlementAddress,
            abi: KageSettlementAbi,
            eventName: "BatchFinalized",
            pollingInterval,
            onLogs(logs) {
              for (const log of logs) {
                const args = log.args;
                if (args.batchNo !== void 0 && args.headerHash) {
                  callbacks.onFinalized?.({
                    batchNo: args.batchNo,
                    headerHash: args.headerHash,
                    txHash: log.transactionHash
                  });
                }
              }
            }
          })
        );
      }
      if (callbacks.onWithdrawn) {
        unwatchers.push(
          publicClient.watchContractEvent({
            address: settlementAddress,
            abi: KageSettlementAbi,
            eventName: "Withdrawn",
            pollingInterval,
            onLogs(logs) {
              for (const log of logs) {
                const args = log.args;
                if (args.batchNo !== void 0 && args.leafHash && args.recipient && args.amount !== void 0) {
                  callbacks.onWithdrawn?.({
                    batchNo: args.batchNo,
                    leafHash: args.leafHash,
                    recipient: args.recipient,
                    amount: args.amount,
                    txHash: log.transactionHash
                  });
                }
              }
            }
          })
        );
      }
      return () => {
        for (const unwatch of unwatchers) {
          unwatch();
        }
      };
    }
  };
}

// src/receipt.ts
function buildReceipt(taskRef, batch, txs) {
  const mandateId = txs.mandateId ?? batch.leaves[0]?.mandateId ?? "0x";
  return {
    version: 1,
    taskRef,
    mandateId,
    batchNo: batch.header.batchNo,
    leafHashes: batch.leaves.map((l) => l.hash),
    txHashes: {
      mandate: txs.mandate,
      batch: txs.batch,
      finalize: txs.finalize,
      withdrawals: [...txs.withdrawals]
    },
    checks: RECEIPT_CHECK_LABELS.map((label, idx) => ({
      id: idx + 1,
      label,
      ok: null
    }))
  };
}
async function verifyReceipt(receipt, client, opts = {}) {
  const checks = RECEIPT_CHECK_LABELS.map((label, idx) => ({
    id: idx + 1,
    label,
    ok: null
  }));
  const emit = (check) => {
    checks[check.id - 1] = check;
    opts.onCheck?.(check);
  };
  let onChainMandate = null;
  let onChainBatch = null;
  try {
    onChainMandate = await client.getMandate(receipt.mandateId);
    let ok = Boolean(onChainMandate && onChainMandate.userKey !== "0x");
    let detail = ok ? "Mandate registered on chain" : "Mandate not found on chain";
    if (ok && opts.mandate) {
      ok = await verifyMandate(opts.mandate);
      detail = ok ? "ML-DSA-87 mandate signature verified" : "Mandate ML-DSA-87 signature invalid";
    } else if (ok && onChainMandate) {
      const keyBytes = fromHexBytes(onChainMandate.userKey);
      if (keyBytes.length === 0) {
        ok = false;
        detail = "Mandate userKey is empty";
      }
    }
    emit({
      id: 1,
      label: RECEIPT_CHECK_LABELS[0],
      ok,
      detail,
      txHash: receipt.txHashes.mandate
    });
  } catch (err) {
    emit({
      id: 1,
      label: RECEIPT_CHECK_LABELS[0],
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
      txHash: receipt.txHashes.mandate
    });
  }
  try {
    onChainBatch = await client.getBatch(receipt.batchNo);
    let ok = Boolean(
      onChainBatch && onChainBatch.batchNo === receipt.batchNo
    );
    let detail = ok ? "Batch header recorded on chain" : "Batch not found on chain";
    if (ok && opts.batch && opts.operatorKey) {
      ok = verifyBatchSig(opts.batch, opts.operatorKey);
      detail = ok ? "Operator ML-DSA-87 batch signature verified" : "Operator ML-DSA-87 batch signature invalid";
    }
    emit({
      id: 2,
      label: RECEIPT_CHECK_LABELS[1],
      ok,
      detail,
      txHash: receipt.txHashes.batch
    });
  } catch (err) {
    emit({
      id: 2,
      label: RECEIPT_CHECK_LABELS[1],
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
      txHash: receipt.txHashes.batch
    });
  }
  try {
    let ok = false;
    let detail = "Batch not loaded";
    if (onChainBatch) {
      if (receipt.leafHashes.length === 0) {
        ok = false;
        detail = "Receipt has no leaf hashes";
      } else {
        const tree = buildTree(receipt.leafHashes);
        const rootMatches = tree.root.toLowerCase() === onChainBatch.actionRoot.toLowerCase();
        const proofOk = receipt.leafHashes.every(
          (lh, idx) => verifyProof(lh, tree.proof(idx), onChainBatch.actionRoot)
        );
        ok = rootMatches && proofOk;
        detail = ok ? `${receipt.leafHashes.length} action(s) verified against actionRoot` : "Merkle root mismatch against on-chain actionRoot";
      }
    }
    emit({
      id: 3,
      label: RECEIPT_CHECK_LABELS[2],
      ok,
      detail
    });
  } catch (err) {
    emit({
      id: 3,
      label: RECEIPT_CHECK_LABELS[2],
      ok: false,
      detail: err instanceof Error ? err.message : String(err)
    });
  }
  try {
    let ok = false;
    let detail = "Batch not loaded";
    if (onChainBatch) {
      const expected = opts.expectedCiphertextHash ?? opts.batch?.header.ciphertextHash;
      if (expected) {
        ok = expected.toLowerCase() === onChainBatch.ciphertextHash.toLowerCase();
        detail = ok ? "Sealed payload ciphertextHash matches on-chain header" : "Ciphertext hash mismatch";
      } else {
        ok = onChainBatch.ciphertextHash !== "0x0000000000000000000000000000000000000000000000000000000000000000";
        detail = ok ? "On-chain ciphertextHash recorded" : "On-chain ciphertextHash is zero";
      }
    }
    emit({
      id: 4,
      label: RECEIPT_CHECK_LABELS[3],
      ok,
      detail
    });
  } catch (err) {
    emit({
      id: 4,
      label: RECEIPT_CHECK_LABELS[3],
      ok: false,
      detail: err instanceof Error ? err.message : String(err)
    });
  }
  try {
    let ok = false;
    let detail = "Batch not loaded";
    if (onChainBatch) {
      const now = opts.nowSeconds ?? BigInt(Math.floor(Date.now() / 1e3));
      if (onChainBatch.challenged) {
        ok = false;
        detail = "Batch was challenged";
      } else if (now < onChainBatch.challengeDeadline && !onChainBatch.finalized) {
        ok = false;
        detail = `Challenge window open until ${onChainBatch.challengeDeadline}`;
      } else {
        ok = true;
        detail = "Challenge window closed with no violations";
      }
    }
    emit({
      id: 5,
      label: RECEIPT_CHECK_LABELS[4],
      ok,
      detail
    });
  } catch (err) {
    emit({
      id: 5,
      label: RECEIPT_CHECK_LABELS[4],
      ok: false,
      detail: err instanceof Error ? err.message : String(err)
    });
  }
  try {
    let ok = false;
    let detail = "Batch not loaded";
    if (onChainBatch) {
      ok = onChainBatch.finalized && !onChainBatch.challenged;
      detail = ok ? "Batch finalized on chain" : "Batch is not finalized";
    }
    emit({
      id: 6,
      label: RECEIPT_CHECK_LABELS[5],
      ok,
      detail,
      txHash: receipt.txHashes.finalize
    });
  } catch (err) {
    emit({
      id: 6,
      label: RECEIPT_CHECK_LABELS[5],
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
      txHash: receipt.txHashes.finalize
    });
  }
  try {
    if (receipt.leafHashes.length === 0) {
      emit({
        id: 7,
        label: RECEIPT_CHECK_LABELS[6],
        ok: false,
        detail: "No leaves to verify"
      });
    } else {
      const statuses = await Promise.all(
        receipt.leafHashes.map((lh) => client.isLeafPaid(lh))
      );
      const paidCount = statuses.filter(Boolean).length;
      const ok = paidCount === receipt.leafHashes.length;
      emit({
        id: 7,
        label: RECEIPT_CHECK_LABELS[6],
        ok,
        detail: ok ? `All ${paidCount}/${receipt.leafHashes.length} leaf withdrawals paid` : `${paidCount}/${receipt.leafHashes.length} leaf withdrawals paid`,
        txHash: receipt.txHashes.withdrawals[0]
      });
    }
  } catch (err) {
    emit({
      id: 7,
      label: RECEIPT_CHECK_LABELS[6],
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
      txHash: receipt.txHashes.withdrawals[0]
    });
  }
  return {
    ...receipt,
    checks
  };
}
async function runDoctorChecks(opts) {
  const checks = [];
  const expectedChainId = opts.chainId ?? DIANA_CHAIN_ID;
  const pqMode = opts.pqMode ?? "real";
  const major = Number(process.versions.node.split(".")[0]);
  checks.push({
    name: "Node.js >= 20",
    ok: major >= 20,
    detail: `v${process.versions.node}`,
    fix: major >= 20 ? void 0 : "Install Node.js 20 or newer."
  });
  const client = createPublicClient({ transport: http(opts.rpcUrl) });
  let chainIdOk = false;
  try {
    const id = await client.getChainId();
    checks.push({
      name: "RPC reachable",
      ok: true,
      detail: opts.rpcUrl
    });
    chainIdOk = id === expectedChainId;
    checks.push({
      name: `Chain ID is ${expectedChainId}`,
      ok: chainIdOk,
      detail: `got ${id}`,
      fix: chainIdOk ? void 0 : `Point KAGE_RPC_URL to chain ${expectedChainId} (or set KAGE_CHAIN_ID=${id}).`
    });
  } catch (err) {
    checks.push({
      name: "RPC reachable",
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
      fix: "Check KAGE_RPC_URL or your network connection."
    });
    checks.push({
      name: `Chain ID is ${expectedChainId}`,
      ok: false,
      detail: "skipped (RPC unreachable)",
      fix: "Fix RPC connectivity first."
    });
  }
  if (opts.accountAddress && opts.accountAddress.startsWith("0x")) {
    try {
      const bal = await client.getBalance({
        address: opts.accountAddress
      });
      const hasQor = bal > 0n;
      checks.push({
        name: "Account has test QOR",
        ok: hasQor,
        detail: `${formatEther(bal)} QOR`,
        fix: hasQor ? void 0 : "Request testnet QOR from the Diana faucet."
      });
    } catch {
      checks.push({
        name: "Account has test QOR",
        ok: false,
        detail: "failed to query balance",
        fix: "Check account address and RPC."
      });
    }
  } else {
    checks.push({
      name: "Account has test QOR",
      ok: false,
      detail: "Account address not set",
      fix: "Configure your account private key or KAGE_ACCOUNT_ADDRESS."
    });
  }
  if (pqMode === "mock") {
    checks.push({
      name: "PQ key registered",
      ok: true,
      detail: "mock mode (MockPqVerifier)"
    });
  } else if (opts.accountAddress) {
    try {
      const status = await keyStatus(opts.accountAddress, {
        restUrl: opts.restUrl
      });
      const ok = status === "registered";
      checks.push({
        name: "PQ key registered",
        ok: opts.requireRegisteredPqKey === false ? true : ok,
        detail: status,
        fix: ok ? void 0 : "Run `kage register-key`."
      });
    } catch {
      checks.push({
        name: "PQ key registered",
        ok: false,
        detail: "REST check failed",
        fix: "Check KAGE_REST_URL or run `kage register-key`."
      });
    }
  } else {
    checks.push({
      name: "PQ key registered",
      ok: false,
      detail: "KAGE_ACCOUNT_ADDRESS not set",
      fix: "Set KAGE_ACCOUNT_ADDRESS in .env."
    });
  }
  if (pqMode === "mock") {
    checks.push({
      name: "EVM window open",
      ok: true,
      detail: "mock mode"
    });
  } else if (opts.accountAddress) {
    try {
      const win = await getEvmWindowStatus(opts.accountAddress, {
        restUrl: opts.restUrl
      });
      const ok = Boolean(win.found && win.live);
      checks.push({
        name: "EVM window open",
        ok: opts.requireEvmWindow === false ? true : ok,
        detail: ok ? "active" : "closed or not found",
        fix: ok ? void 0 : "Open an EVM authorization window before writes."
      });
    } catch {
      checks.push({
        name: "EVM window open",
        ok: false,
        detail: "REST check failed",
        fix: "Check KAGE_REST_URL."
      });
    }
  } else {
    checks.push({
      name: "EVM window open",
      ok: false,
      detail: "KAGE_ACCOUNT_ADDRESS not set",
      fix: "Set KAGE_ACCOUNT_ADDRESS in .env."
    });
  }
  if (opts.settlementAddress) {
    try {
      const code = await client.getCode({ address: opts.settlementAddress });
      const ok = Boolean(code && code !== "0x");
      checks.push({
        name: "KageSettlement contract",
        ok,
        detail: ok ? opts.settlementAddress : "no bytecode at address",
        fix: ok ? void 0 : "Deploy KageSettlement or update KAGE_SETTLEMENT_ADDRESS."
      });
    } catch {
      checks.push({
        name: "KageSettlement contract",
        ok: false,
        detail: "RPC error",
        fix: "Check KAGE_SETTLEMENT_ADDRESS and RPC."
      });
    }
  } else {
    checks.push({
      name: "KageSettlement contract",
      ok: false,
      detail: "KAGE_SETTLEMENT_ADDRESS not set",
      fix: "Set KAGE_SETTLEMENT_ADDRESS in .env."
    });
  }
  return checks;
}

export { KageSettlementAbi, buildBatch, buildChallenge, buildMandate, buildReceipt, buildRevocation, buildTree, checkBatch, checkV1, checkV2, checkV3, checkV4, checkV5, checkV6, ciphertextHash, createKageClient, ensureEvmWindow, explorerAddress, explorerTx, fetchKemPublicKey, generateKeys, getEvmWindowStatus, getPqMode, hashHeader, hashLeaf, hashMandate, hashPair, keyStatus, mockSign, mockVerify, nextLeaf, openEnvelope, openTask, qoreToEvmAddress, qoreToQorAddress, registerKey, runDoctorChecks, sealFor, sealTask, setPqMode, sign, signBatch, signLeaf, signMandate, signRevocation, verify, verifyBatchSig, verifyLeafSig, verifyMandate, verifyProof, verifyReceipt, verifyRevocation };
//# sourceMappingURL=index.js.map
//# sourceMappingURL=index.js.map