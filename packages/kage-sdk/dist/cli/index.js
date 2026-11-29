#!/usr/bin/env node

// src/constants.ts
var SDK_VERSION = "0.1.0";
var DIANA_CHAIN_ID = 9800;
var DIANA_DEFAULT_EVM_RPC = "https://evm-testnet.qore.host";
var DIANA_DEFAULT_REST = "https://api-testnet.qore.host";
var EXPLORER_BASE_URL = "https://explore.qore.network";
var ML_DSA_87_PUBLIC_KEY_LENGTH = 2592;
var ML_DSA_87_SECRET_KEY_LENGTH = 4896;
var ML_DSA_87_SIGNATURE_LENGTH = 4627;
var ZERO_BYTES32 = "0x0000000000000000000000000000000000000000000000000000000000000000";
var ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
var MAX_MANDATE_RECIPIENTS = 8;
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

// src/doctor.ts
import { createPublicClient, formatEther, http } from "viem";

// src/pq.ts
import { encodeAbiParameters as encodeAbiParameters2, hexToBytes as hexToBytes2, keccak256 as keccak2562, bytesToHex as bytesToHex2 } from "viem";

// src/adapters/qorechain.ts
import {
  generatePqcKeypair,
  pqcSign,
  pqcVerify,
  fetchPqcStatus,
  fetchEvmWindow,
  fetchKemKey,
  openEvmWindowMsg,
  ensurePqcRegistered,
  getNetwork,
  createClient,
  explorerTxUrl,
  explorerAddressUrl,
  qorToEvm,
  evmToQor
} from "@qorechain/sdk";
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
function qoreExplorerTxUrl(baseUrl, txHash) {
  return explorerTxUrl({ explorerUrl: baseUrl }, txHash) ?? `${baseUrl}/tx/${txHash}`;
}
function qoreExplorerAddressUrl(baseUrl, address) {
  return explorerAddressUrl({ explorerUrl: baseUrl }, address) ?? `${baseUrl}/address/${address}`;
}

// src/adapters/qoreseal.ts
import {
  generateSealKeys,
  seal,
  open,
  parseEnvelope,
  ML_KEM_1024_PUBLIC_KEY_LENGTH,
  ML_KEM_1024_SECRET_KEY_LENGTH,
  X25519_KEY_LENGTH,
  QoreSealError,
  isQoreSealError
} from "@qorechain/qoreseal";
function qoreSealGenerateKeys() {
  return generateSealKeys();
}

// src/encoding.ts
import {
  bytesToHex,
  encodeAbiParameters,
  hexToBytes,
  isAddress,
  isHex,
  keccak256,
  toBytes
} from "viem";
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

// src/pq.ts
var configuredPqMode;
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
  return typeof digest === "string" ? digest.toLowerCase() : bytesToHex2(bytes);
}
function mockSign(digest, publicKey) {
  const pkBytes = publicKey instanceof Uint8Array ? publicKey : publicKey.bytes;
  if (pkBytes.length !== ML_DSA_87_PUBLIC_KEY_LENGTH) {
    throw new KageSignatureError(
      `Invalid ML-DSA-87 public key length for mockSign: expected ${ML_DSA_87_PUBLIC_KEY_LENGTH}, got ${pkBytes.length}`
    );
  }
  const digestHex = toDigestHex(digest);
  const pubKeyHash = keccak2562(pkBytes);
  const tag = keccak2562(
    encodeAbiParameters2(
      [{ type: "bytes32" }, { type: "bytes32" }],
      [pubKeyHash, digestHex]
    )
  );
  const bytes = new Uint8Array(ML_DSA_87_SIGNATURE_LENGTH);
  bytes.set(hexToBytes2(tag), 0);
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
  const pubKeyHash = keccak2562(pkBytes);
  const expectedTag = hexToBytes2(
    keccak2562(
      encodeAbiParameters2(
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

// src/doctor.ts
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

// src/cli/intro/color.ts
function detectColorLevel(opts) {
  if (opts?.noColor || opts?.json) return "none";
  if (typeof process !== "undefined") {
    if (process.env.NO_COLOR !== void 0 && process.env.NO_COLOR !== "") {
      return "none";
    }
    const colorterm = process.env.COLORTERM ?? "";
    if (colorterm === "truecolor" || colorterm === "24bit") {
      return "truecolor";
    }
    const term = process.env.TERM ?? "";
    if (term === "dumb") return "none";
    if (term.includes("256color")) return "256";
    if (process.stdout && !process.stdout.isTTY) return "none";
  }
  return "16";
}
function rgbFg(r, g, b) {
  return `\x1B[38;2;${r};${g};${b}m`;
}
function rgbBg(r, g, b) {
  return `\x1B[48;2;${r};${g};${b}m`;
}
function ansi256Fg(code) {
  return `\x1B[38;5;${code}m`;
}
function ansi256Bg(code) {
  return `\x1B[48;5;${code}m`;
}
var RESET = "\x1B[0m";
var BOLD = "\x1B[1m";
function lerpRgb(a, b, t) {
  const clamped = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] + (b[0] - a[0]) * clamped),
    Math.round(a[1] + (b[1] - a[1]) * clamped),
    Math.round(a[2] + (b[2] - a[2]) * clamped)
  ];
}
function styleText(text, level, role) {
  if (level === "none") return text;
  if (level === "truecolor") {
    const map = {
      lit: rgbFg(255, 255, 255),
      dimStart: rgbFg(58, 58, 60),
      corona: rgbFg(90, 90, 96),
      moon: rgbFg(155, 140, 255),
      mint: rgbFg(142, 240, 196),
      error: rgbFg(255, 122, 144),
      violet: rgbFg(155, 140, 255),
      dim: rgbFg(130, 130, 140)
    };
    return `${map[role]}${text}${RESET}`;
  }
  if (level === "256") {
    const map = {
      lit: 231,
      dimStart: 237,
      corona: 240,
      moon: 141,
      mint: 121,
      error: 211,
      violet: 141,
      dim: 244
    };
    return `${ansi256Fg(map[role])}${text}${RESET}`;
  }
  const map16 = {
    lit: "\x1B[97m",
    dimStart: "\x1B[90m",
    corona: "\x1B[90m",
    moon: "\x1B[95m",
    mint: "\x1B[92m",
    error: "\x1B[91m",
    violet: "\x1B[95m",
    dim: "\x1B[90m"
  };
  return `${map16[role]}${text}${RESET}`;
}

// src/cli/ui/table.ts
function formatMark(status, color) {
  if (status === "ok") return styleText("\u2713", color, "mint");
  if (status === "fail") return styleText("\u2717", color, "error");
  return styleText("?", color, "dim");
}
function formatKvRows(rows, color, keyWidth = 12) {
  return rows.map((row) => {
    const k = row.key.padEnd(keyWidth, " ");
    const v = row.value;
    if (!row.status) {
      return `${styleText(k, color, "dim")}${v}`;
    }
    const mark = formatMark(row.status, color);
    const st = row.statusText ? row.status === "ok" ? styleText(row.statusText, color, "mint") : row.status === "fail" ? styleText(row.statusText, color, "error") : styleText(row.statusText, color, "dim") : "";
    return `${styleText(k, color, "dim")}${v}  ${mark}${st ? " " + st : ""}`;
  });
}

// src/cli/commands/doctor.ts
async function runDoctor(config, color) {
  const checks = await runDoctorChecks({
    rpcUrl: config.rpcUrl,
    restUrl: config.restUrl,
    settlementAddress: config.settlementAddress,
    accountAddress: config.accountAddress
  });
  if (config.json) {
    process.stdout.write(JSON.stringify({ checks }, null, 2) + "\n");
  } else {
    for (const c of checks) {
      const mark = formatMark(c.ok ? "ok" : "fail", color);
      process.stdout.write(
        `  ${mark} ${c.name.padEnd(26, " ")} ${styleText(c.detail, color, "dim")}
`
      );
      if (!c.ok && c.fix) {
        process.stdout.write(
          `    ${styleText(`Fix: ${c.fix}`, color, "error")}
`
        );
      }
    }
  }
  return checks.every((c) => c.ok) ? 0 : 1;
}

// src/cli/commands/home.ts
import { createPublicClient as createPublicClient2, http as http2 } from "viem";

// src/cli/intro/render.ts
var INTRO_DURATION_S = 1.15;
var GRID_W = 28;
var GRID_H = 20;
var ROWS = 10;
var CX = 13.5;
var CY = 9.5;
var K = 6.4 / 7;
var R = 6.4;
var SHADOW_R = 0.886 * R;
var FINAL_SHADOW_DX = 2.6 * K;
var FINAL_SHADOW_DY = -1.8 * K;
var CORONA_R = 9.2 * K;
var MOON_DX = 7.4 * K;
var MOON_DY = -6.6 * K;
var MOON_R = 1.15 * K;
function easeOutCubic(x) {
  const c = Math.max(0, Math.min(1, x));
  return 1 - Math.pow(1 - c, 3);
}
function easeOutQuad(x) {
  const c = Math.max(0, Math.min(1, x));
  return 1 - (1 - c) * (1 - c);
}
function clamp01(x) {
  return Math.max(0, Math.min(1, x));
}
function supersample(px, py, predicate) {
  let count = 0;
  const offsets = [-0.25, 0.25];
  for (const ox of offsets) {
    for (const oy of offsets) {
      if (predicate(px + ox, py + oy)) {
        count++;
      }
    }
  }
  return count >= 2;
}
function colorForPixel(kind, t, level) {
  if (kind === "empty") return null;
  if (level === "truecolor") {
    let rgb;
    if (kind === "lit") {
      const fade = clamp01(t / 0.18);
      rgb = lerpRgb([58, 58, 60], [255, 255, 255], fade);
    } else if (kind === "corona") {
      const fade = easeOutQuad((t - 0.45) / (0.8 - 0.45));
      rgb = lerpRgb([48, 48, 48], [90, 90, 96], fade);
    } else {
      rgb = t < 0.76 ? [255, 255, 255] : [155, 140, 255];
    }
    return {
      fg: rgbFg(rgb[0], rgb[1], rgb[2]),
      bg: rgbBg(rgb[0], rgb[1], rgb[2])
    };
  }
  if (level === "256") {
    let code = 231;
    if (kind === "lit") {
      const fade = clamp01(t / 0.18);
      code = fade < 0.35 ? 237 : fade < 0.7 ? 245 : 231;
    } else if (kind === "corona") {
      const fade = easeOutQuad((t - 0.45) / (0.8 - 0.45));
      code = Math.round(236 + fade * 4);
    } else {
      code = t < 0.76 ? 231 : 141;
    }
    return { fg: ansi256Fg(code), bg: ansi256Bg(code) };
  }
  const fgMap = {
    lit: t < 0.1 ? "\x1B[90m" : "\x1B[97m",
    corona: "\x1B[90m",
    moon: t < 0.76 ? "\x1B[97m" : "\x1B[95m"
  };
  const bgMap = {
    lit: t < 0.1 ? "\x1B[100m" : "\x1B[107m",
    corona: "\x1B[100m",
    moon: t < 0.76 ? "\x1B[107m" : "\x1B[105m"
  };
  return { fg: fgMap[kind], bg: bgMap[kind] };
}
function renderFrame(t, options) {
  const time = Math.max(0, Math.min(INTRO_DURATION_S, t));
  let shadowActive = false;
  let shadowCx = CX + 2.2 * R;
  let shadowCy = CY + FINAL_SHADOW_DY;
  if (time >= 0.12) {
    shadowActive = true;
    const p = easeOutCubic((time - 0.12) / (0.7 - 0.12));
    const startDx = 2.2 * R;
    shadowCx = CX + startDx + (FINAL_SHADOW_DX - startDx) * p;
  }
  const showCorona = time >= 0.45;
  const showMoon = time >= 0.7;
  const grid = Array.from(
    { length: GRID_H },
    () => Array.from({ length: GRID_W }, () => "empty")
  );
  for (let py = 0; py < GRID_H; py++) {
    for (let px = 0; px < GRID_W; px++) {
      const inShadow = shadowActive && supersample(
        px,
        py,
        (x, y) => Math.hypot(x - shadowCx, y - shadowCy) <= SHADOW_R
      );
      const inLitDisc = supersample(
        px,
        py,
        (x, y) => Math.hypot(x - CX, y - CY) <= R
      );
      if (inLitDisc && !inShadow) {
        grid[py][px] = "lit";
        continue;
      }
      if (showMoon) {
        const inMoon = supersample(
          px,
          py,
          (x, y) => Math.hypot(x - (CX + MOON_DX), y - (CY + MOON_DY)) <= MOON_R
        );
        if (inMoon) {
          grid[py][px] = "moon";
          continue;
        }
      }
      if (showCorona && !inLitDisc && !inShadow) {
        const dist = Math.hypot(px - CX, py - CY);
        if (Math.abs(dist - CORONA_R) < 0.55) {
          grid[py][px] = "corona";
        }
      }
    }
  }
  const lines = [];
  for (let row = 0; row < ROWS; row++) {
    const topY = row * 2;
    const botY = row * 2 + 1;
    let line = "";
    for (let col = 0; col < GRID_W; col++) {
      const top = grid[topY][col];
      const bot = grid[botY][col];
      if (options.color === "none") {
        if (top === "lit" && bot === "lit") line += "\u2588";
        else if (top === "lit") line += "\u2580";
        else if (bot === "lit") line += "\u2584";
        else if (top === "moon" || bot === "moon") line += "\u2022";
        else if (top === "corona" || bot === "corona") line += "\xB7";
        else line += " ";
        continue;
      }
      if (top === "empty" && bot === "empty") {
        line += " ";
      } else if (top !== "empty" && bot === "empty") {
        const c = colorForPixel(top, time, options.color);
        line += `${c.fg}\u2580${RESET}`;
      } else if (top === "empty" && bot !== "empty") {
        const c = colorForPixel(bot, time, options.color);
        line += `${c.fg}\u2584${RESET}`;
      } else if (top === bot) {
        const c = colorForPixel(top, time, options.color);
        line += `${c.fg}\u2588${RESET}`;
      } else {
        const ct = colorForPixel(top, time, options.color);
        const cb = colorForPixel(bot, time, options.color);
        line += `${ct.fg}${cb.bg}\u2580${RESET}`;
      }
    }
    if (row === 4 && time >= 0.78) {
      const letters = Math.min(4, Math.floor((time - 0.78) / 0.07) + 1);
      const word = "kage".slice(0, letters);
      const styledWord = options.color === "none" ? word : `${BOLD}${styleText(word, options.color, "lit")}`;
      line += "  " + styledWord;
    } else if (row === 5 && time >= 1.04) {
      const tagline = "AI proposes. The rollup enforces.";
      line += "  " + styleText(tagline, options.color, "dim");
    }
    lines.push(line.replace(/\s+$/, ""));
  }
  return lines;
}

// src/cli/intro/play.ts
function shouldPlayMode(opts) {
  const isTty = Boolean(process.stdout.isTTY);
  const cols = process.stdout.columns ?? 80;
  const rows = process.stdout.rows ?? 24;
  if (!isTty || opts.json || opts.quiet || cols < 44 || rows < 16) {
    return "minimal";
  }
  if (opts.noIntro || process.env.KAGE_NO_INTRO === "1" || process.env.CI !== void 0 || process.env.TERM === "dumb" || process.env.KAGE_REDUCED_MOTION === "1") {
    return "static";
  }
  return "animate";
}
async function playIntro(opts) {
  const color = detectColorLevel({ json: opts.json });
  const mode = shouldPlayMode(opts);
  if (mode === "minimal") {
    if (!opts.json && !opts.quiet) {
      process.stdout.write(`kage ${opts.version}
`);
    }
    return color;
  }
  const width = process.stdout.columns ?? 80;
  if (mode === "static") {
    const finalLines = renderFrame(INTRO_DURATION_S, { width, color });
    process.stdout.write(finalLines.join("\n") + "\n");
    return color;
  }
  let skipped = false;
  let cleanedUp = false;
  const lineCount = 10;
  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    process.stdout.write("\x1B[?25h");
    if (process.stdin.isTTY && process.stdin.setRawMode) {
      try {
        process.stdin.setRawMode(false);
      } catch {
      }
      process.stdin.pause();
    }
    process.stdin.removeListener("data", onKey);
    process.removeListener("SIGINT", onSignal);
    process.removeListener("SIGTERM", onSignal);
  };
  const onKey = () => {
    skipped = true;
  };
  const onSignal = () => {
    cleanup();
    process.exit(130);
  };
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);
  if (process.stdin.isTTY && process.stdin.setRawMode) {
    try {
      process.stdin.setRawMode(true);
      process.stdin.resume();
      process.stdin.on("data", onKey);
    } catch {
    }
  }
  try {
    process.stdout.write("\x1B[?25l");
    const firstFrame = renderFrame(0, { width, color });
    process.stdout.write(firstFrame.join("\n") + "\n");
    const startMs = performance.now();
    const frameIntervalMs = 1e3 / 24;
    while (!skipped) {
      const elapsedS = (performance.now() - startMs) / 1e3;
      if (elapsedS >= INTRO_DURATION_S) break;
      const frame = renderFrame(elapsedS, { width, color });
      process.stdout.write(`\x1B[${lineCount}A` + frame.join("\n") + "\n");
      await new Promise((r) => setTimeout(r, frameIntervalMs));
    }
    const finalFrame = renderFrame(INTRO_DURATION_S, { width, color });
    process.stdout.write(`\x1B[${lineCount}A` + finalFrame.join("\n") + "\n");
  } finally {
    cleanup();
  }
  return color;
}

// src/cli/ui/box.ts
var ANSI_RE = /\x1b\[[0-9;]*m/g;
function stripAnsi(str) {
  return str.replace(ANSI_RE, "");
}
function visibleLength(str) {
  return stripAnsi(str).length;
}
function renderBox(lines, opts) {
  const cols = typeof process !== "undefined" ? process.stdout.columns ?? 80 : 80;
  const boxWidth = opts.width ?? Math.min(64, Math.max(40, cols - 2));
  const innerWidth = boxWidth - 2;
  const pad = 2;
  const border = (s) => styleText(s, opts.color, "violet");
  const top = border(`\u256D${"\u2500".repeat(innerWidth)}\u256E`);
  const bottom = border(`\u2570${"\u2500".repeat(innerWidth)}\u256F`);
  const body = lines.map((line) => {
    const vis = visibleLength(line);
    const contentWidth = innerWidth - pad * 2;
    const rightPad = Math.max(0, contentWidth - vis);
    return `${border("\u2502")}${" ".repeat(pad)}${line}${" ".repeat(rightPad + pad)}${border("\u2502")}`;
  });
  return [top, ...body, bottom].join("\n");
}

// src/cli/commands/home.ts
function withTimeout(promise, ms) {
  return new Promise((resolve3, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve3(v);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}
function shortAddress(addr) {
  if (addr.length <= 12) return addr;
  return `${addr.slice(0, 6)}\u2026${addr.slice(-4)}`;
}
async function checkNetwork(config) {
  try {
    const client = createPublicClient2({ transport: http2(config.rpcUrl) });
    const id = await withTimeout(client.getChainId(), 2500);
    if (id === DIANA_CHAIN_ID) {
      return { status: "ok", text: "reachable" };
    }
    return { status: "fail", text: `wrong chain ${id}` };
  } catch {
    return { status: "fail", text: "unreachable" };
  }
}
async function checkContract(config) {
  if (!config.settlementAddress) {
    return { status: "unknown", text: "not configured" };
  }
  try {
    const client = createPublicClient2({ transport: http2(config.rpcUrl) });
    const code = await withTimeout(
      client.getCode({ address: config.settlementAddress }),
      2500
    );
    if (code && code !== "0x") {
      return { status: "ok", text: "found" };
    }
    return { status: "fail", text: "no code" };
  } catch {
    return { status: "fail", text: "rpc error" };
  }
}
async function checkPqKey(config) {
  if (!config.accountAddress) {
    return { status: "unknown", text: "not configured" };
  }
  try {
    const status = await withTimeout(
      keyStatus(config.accountAddress, { restUrl: config.restUrl }),
      2500
    );
    if (status === "registered") {
      return { status: "ok", text: "registered" };
    }
    return {
      status: "fail",
      text: "not registered: run kage register-key"
    };
  } catch {
    return { status: "fail", text: "check failed" };
  }
}
async function runHome(config) {
  const netPromise = checkNetwork(config);
  const contractPromise = checkContract(config);
  const pqPromise = checkPqKey(config);
  if (config.json) {
    const [network2, contract2, pqKey2] = await Promise.all([
      netPromise,
      contractPromise,
      pqPromise
    ]);
    process.stdout.write(
      JSON.stringify(
        {
          version: SDK_VERSION,
          chainId: DIANA_CHAIN_ID,
          rpcUrl: config.rpcUrl,
          settlementAddress: config.settlementAddress ?? null,
          keysFile: config.keysFile,
          checks: { network: network2, contract: contract2, pqKey: pqKey2 }
        },
        null,
        2
      ) + "\n"
    );
    return;
  }
  const color = await playIntro({
    noIntro: config.noIntro,
    quiet: config.quiet,
    json: config.json,
    version: SDK_VERSION
  });
  if (config.quiet) return;
  const [network, contract, pqKey] = await Promise.all([
    netPromise,
    contractPromise,
    pqPromise
  ]);
  const cols = process.stdout.columns ?? 80;
  const boxWidth = Math.min(64, Math.max(40, cols - 2));
  const innerContentWidth = boxWidth - 6;
  const formatRow = (label, mid, res) => {
    const left = `${styleText(label.padEnd(11, " "), color, "dim")} ${mid}`;
    const mark = formatMark(res.status, color);
    const statusLabel = res.status === "ok" ? styleText(res.text, color, "mint") : res.status === "fail" ? styleText(res.text, color, "error") : styleText(res.text, color, "dim");
    const right = `${mark} ${statusLabel}`;
    const gap = Math.max(
      1,
      innerContentWidth - visibleLength(left) - visibleLength(right)
    );
    return `${left}${" ".repeat(gap)}${right}`;
  };
  const contractLabel = config.settlementAddress ? `KageSettlement ${shortAddress(config.settlementAddress)}` : "KageSettlement (unset)";
  const lines = [
    `${styleText("\u2726", color, "violet")} Welcome to Kage SDK  ${styleText(`v${SDK_VERSION}`, color, "dim")}`,
    "",
    formatRow("Network", "QoreChain Diana \xB7 chain 9800", network),
    formatRow("Contract", contractLabel, contract),
    formatRow("PQ key", "ML-DSA-87", pqKey),
    `${styleText("Keys file".padEnd(11, " "), color, "dim")} ${config.keysFile}`,
    "",
    `${styleText("Try:", color, "dim")}  kage doctor \xB7 kage mandate create \xB7 kage verify <file>`
  ];
  process.stdout.write("\n" + renderBox(lines, { width: boxWidth, color }) + "\n");
  process.stdout.write(
    styleText(
      "Docs: README.md \xB7 Tip: KAGE_NO_INTRO=1 skips the animation",
      color,
      "dim"
    ) + "\n"
  );
}

// src/node.ts
import { chmod, readFile, writeFile } from "fs/promises";
import { existsSync, readFileSync } from "fs";
import { resolve } from "path";
function serializeKeyBundle(bundle) {
  return {
    version: 1,
    alg: { dsa: "ML-DSA-87", kem: "ML-KEM-1024" },
    dsa: {
      publicKey: toHexBytes(bundle.dsa.publicKey.bytes),
      secretKey: toHexBytes(bundle.dsa.secretKey.bytes)
    },
    kem: {
      publicKey: toHexBytes(bundle.kem.publicKey.bytes),
      secretKey: toHexBytes(bundle.kem.secretKey.bytes)
    }
  };
}
function deserializeKeyBundle(raw) {
  const dsaPk = fromHexBytes(raw.dsa.publicKey);
  const kemPk = fromHexBytes(raw.kem.publicKey);
  return {
    dsa: {
      publicKey: { alg: "ML-DSA-87", bytes: dsaPk },
      secretKey: {
        alg: "ML-DSA-87",
        bytes: fromHexBytes(raw.dsa.secretKey),
        publicKey: dsaPk
      }
    },
    kem: {
      publicKey: { alg: "ML-KEM-1024", bytes: kemPk },
      secretKey: {
        alg: "ML-KEM-1024",
        bytes: fromHexBytes(raw.kem.secretKey),
        publicKey: kemPk
      }
    }
  };
}
async function saveKeyFile(filePath, bundle, opts) {
  const absPath = resolve(filePath);
  if (!opts?.force && existsSync(absPath)) {
    throw new KageValidationError(
      `Key file already exists at ${absPath}`,
      "out",
      "Pass --force to overwrite the existing key file."
    );
  }
  const json = JSON.stringify(serializeKeyBundle(bundle), null, 2) + "\n";
  await writeFile(absPath, json, { mode: 384 });
  await chmod(absPath, 384);
  return absPath;
}
async function loadKeyFile(filePath) {
  const absPath = resolve(filePath);
  if (!existsSync(absPath)) {
    throw new NotReadyError(
      `Key file not found: ${absPath}`,
      "Run `kage keygen` to create a post-quantum key pair."
    );
  }
  const content = await readFile(absPath, "utf8");
  const parsed = JSON.parse(content);
  return deserializeKeyBundle(parsed);
}
function loadDotEnv(cwd = process.cwd()) {
  const envPath = resolve(cwd, ".env");
  const result = {};
  if (!existsSync(envPath)) return result;
  const lines = readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (val.startsWith('"') && val.endsWith('"') || val.startsWith("'") && val.endsWith("'")) {
      val = val.slice(1, -1);
    }
    result[key] = val;
  }
  return result;
}

// src/cli/commands/keygen.ts
async function runKeygen(config, opts, color) {
  const outPath = opts.out ?? config.keysFile;
  const bundle = await generateKeys();
  const saved = await saveKeyFile(outPath, bundle, { force: opts.force });
  if (config.json) {
    process.stdout.write(
      JSON.stringify(
        {
          path: saved,
          dsaPublicKeyBytes: bundle.dsa.publicKey.bytes.length,
          kemPublicKeyBytes: bundle.kem.publicKey.bytes.length
        },
        null,
        2
      ) + "\n"
    );
    return 0;
  }
  const mark = formatMark("ok", color);
  process.stdout.write(
    `${mark} Generated ML-DSA-87 + ML-KEM-1024 keypair \u2192 ${saved} (mode 600)
`
  );
  process.stdout.write(
    styleText("  Keep this file secret and never commit it to git.\n", color, "dim")
  );
  return 0;
}

// src/cli/commands/mandate.ts
import { createInterface } from "readline/promises";
import { stdin, stdout } from "process";

// src/chain.ts
import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient as createPublicClient3,
  createWalletClient,
  decodeFunctionData,
  defineChain,
  encodeAbiParameters as encodeAbiParameters3,
  http as http3,
  parseEventLogs
} from "viem";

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
  return encodeAbiParameters3(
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
  const publicClient = createPublicClient3({
    chain,
    transport: http3(rpcUrl)
  });
  const walletClient = config.account ? createWalletClient({
    account: config.account,
    chain,
    transport: http3(rpcUrl)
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

// src/mandate.ts
import { isAddress as isAddress2 } from "viem";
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
  if (!isAddress2(input.asset)) {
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
    if (!isAddress2(recipient)) {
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

// src/cli/commands/mandate.ts
async function runMandate(subcommand, args, config, color) {
  if (subcommand === "create") {
    const keys = await loadKeyFile(config.keysFile);
    const rl = createInterface({ input: stdin, output: stdout });
    try {
      const asset = (await rl.question(`Asset address [${ZERO_ADDRESS}]: `)).trim() || ZERO_ADDRESS;
      const recipientsRaw = (await rl.question("Recipient addresses (comma-separated): ")).trim();
      const recipients = recipientsRaw.split(",").map((s) => s.trim()).filter(Boolean);
      const perTxCap = BigInt(
        (await rl.question("Per-tx cap (base units) [1000000]: ")).trim() || "1000000"
      );
      const totalCap = BigInt(
        (await rl.question("Total cap (base units) [5000000]: ")).trim() || "5000000"
      );
      const now = BigInt(Math.floor(Date.now() / 1e3));
      const duration = BigInt(
        (await rl.question("Validity seconds [86400]: ")).trim() || "86400"
      );
      const mandate = buildMandate({
        userKey: keys.dsa.publicKey,
        agentKey: keys.dsa.publicKey,
        asset,
        recipients,
        perTxCap,
        totalCap,
        validFrom: now,
        expiresAt: now + duration
      });
      const signed = await signMandate(mandate, keys.dsa.secretKey);
      if (config.json) {
        process.stdout.write(serializeJson(signed, 2) + "\n");
      } else {
        process.stdout.write(
          `${formatMark("ok", color)} Signed mandate ${signed.id}
`
        );
      }
      return 0;
    } finally {
      rl.close();
    }
  }
  if (subcommand === "show") {
    const id = args[0];
    if (!id) {
      process.stderr.write("Usage: kage mandate show <mandateId>\n");
      return 1;
    }
    if (!config.settlementAddress) {
      process.stderr.write("KAGE_SETTLEMENT_ADDRESS is required.\n");
      return 1;
    }
    const client = createKageClient({
      rpcUrl: config.rpcUrl,
      settlementAddress: config.settlementAddress
    });
    const m = await client.getMandate(id);
    if (config.json) {
      process.stdout.write(serializeJson(m, 2) + "\n");
    } else {
      const rows = formatKvRows(
        [
          { key: "Mandate ID", value: id },
          { key: "Asset", value: m.asset },
          { key: "Recipients", value: m.recipients.join(", ") },
          { key: "Per-tx cap", value: m.perTxCap.toString() },
          { key: "Total cap", value: m.totalCap.toString() },
          { key: "Valid from", value: m.validFrom.toString() },
          { key: "Expires at", value: m.expiresAt.toString() },
          { key: "Active", value: String(m.active) }
        ],
        color
      );
      process.stdout.write(rows.join("\n") + "\n");
    }
    return 0;
  }
  if (subcommand === "revoke") {
    const id = args[0];
    if (!id) {
      process.stderr.write("Usage: kage mandate revoke <mandateId>\n");
      return 1;
    }
    const keys = await loadKeyFile(config.keysFile);
    const rev = buildRevocation(id, BigInt(Math.floor(Date.now() / 1e3)));
    const signedRev = await signRevocation(rev, keys.dsa.secretKey);
    if (config.json) {
      process.stdout.write(serializeJson(signedRev, 2) + "\n");
    } else {
      process.stdout.write(
        `${formatMark("ok", color)} Signed revocation for ${id}
`
      );
      if (config.settlementAddress) {
        process.stdout.write(
          `  Explorer: ${explorerTx(id)}
`
        );
      }
    }
    return 0;
  }
  process.stderr.write("Usage: kage mandate <create | show <id> | revoke <id>>\n");
  return 1;
}

// src/cli/ui/spinner.ts
var FRAMES = ["\u280B", "\u2819", "\u2839", "\u2838", "\u283C", "\u2834", "\u2826", "\u2827", "\u2807", "\u280F"];
var Spinner = class {
  idx = 0;
  timer = null;
  text;
  constructor(text) {
    this.text = text;
  }
  start() {
    if (!process.stdout.isTTY) {
      process.stdout.write(`${this.text}...
`);
      return;
    }
    this.render();
    this.timer = setInterval(() => {
      this.idx = (this.idx + 1) % FRAMES.length;
      this.render();
    }, 80);
  }
  render() {
    const frame = FRAMES[this.idx];
    process.stdout.write(`\r\x1B[2K${frame} ${this.text}`);
  }
  stop(finalLine) {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (process.stdout.isTTY) {
      process.stdout.write("\r\x1B[2K");
    }
    if (finalLine) {
      process.stdout.write(finalLine + "\n");
    }
  }
};

// src/cli/commands/register-key.ts
async function runRegisterKey(config, color) {
  const keys = await loadKeyFile(config.keysFile);
  const address = config.accountAddress;
  if (!address) {
    if (config.json) {
      process.stdout.write(
        JSON.stringify({
          error: "KAGE_ACCOUNT_ADDRESS is required",
          dsaPublicKeyLength: keys.dsa.publicKey.bytes.length
        }) + "\n"
      );
    } else {
      process.stdout.write(
        `${formatMark("fail", color)} Set KAGE_ACCOUNT_ADDRESS (qor1...) in .env to register your PQ key on Diana.
`
      );
    }
    return 1;
  }
  const spinner = config.json ? null : new Spinner("Checking PQ key status on Diana");
  spinner?.start();
  const status = await keyStatus(address, { restUrl: config.restUrl });
  spinner?.stop();
  const explorerUrl = explorerAddress(address);
  if (status === "registered") {
    if (config.json) {
      process.stdout.write(
        JSON.stringify({ status: "registered", address, explorerUrl }) + "\n"
      );
    } else {
      process.stdout.write(
        `${formatMark("ok", color)} PQ key already registered for ${address}
`
      );
      process.stdout.write(
        `  ${styleText(explorerUrl, color, "dim")}
`
      );
    }
    return 0;
  }
  if (config.json) {
    process.stdout.write(
      JSON.stringify({
        status: "not-registered",
        address,
        explorerBase: EXPLORER_BASE_URL,
        hint: "Submit MsgRegisterPQCKey with your funded QoreChain signer."
      }) + "\n"
    );
  } else {
    process.stdout.write(
      `${formatMark("unknown", color)} Key not yet registered on Diana for ${address}.
`
    );
    process.stdout.write(
      styleText(
        "  Fund your account on Diana testnet and submit MsgRegisterPQCKey via @qorechain/sdk.\n",
        color,
        "dim"
      )
    );
  }
  return 0;
}

// src/cli/commands/verify.ts
import { readFile as readFile2 } from "fs/promises";
import { resolve as resolve2 } from "path";

// src/merkle.ts
import { concatHex, keccak256 as keccak2563 } from "viem";
function hashPair(a, b) {
  return a.toLowerCase() <= b.toLowerCase() ? keccak2563(concatHex([a, b])) : keccak2563(concatHex([b, a]));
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
function hashHeader(header) {
  return encodeBatchHeaderStructHash(header);
}
function verifyBatchSig(batch, operatorKey, domain) {
  const expectedHash = hashHeader(batch.header);
  if (expectedHash !== batch.headerHash) {
    return false;
  }
  const digest = signingDigest(batch.headerHash, domain);
  return verify(digest, batch.operatorSig, operatorKey);
}

// src/receipt.ts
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

// src/cli/commands/verify.ts
async function runVerify(filePath, config, color) {
  if (!filePath) {
    process.stderr.write("Usage: kage verify <receipt.json>\n");
    return 1;
  }
  const raw = await readFile2(resolve2(filePath), "utf8");
  const parsed = JSON.parse(raw);
  const receipt = {
    ...parsed,
    batchNo: parseBigIntField(parsed.batchNo)
  };
  const client = createKageClient({
    rpcUrl: config.rpcUrl,
    settlementAddress: config.settlementAddress ?? ZERO_ADDRESS
  });
  const verified = await verifyReceipt(receipt, client, {
    onCheck(check) {
      if (!config.json) {
        const mark = formatMark(
          check.ok ? "ok" : "fail",
          color
        );
        const detail = check.detail ? styleText(` (${check.detail})`, color, "dim") : "";
        process.stdout.write(`  ${mark} [${check.id}/7] ${check.label}${detail}
`);
      }
    }
  });
  const passed = verified.checks.filter((c) => c.ok === true).length;
  if (config.json) {
    process.stdout.write(serializeJson(verified, 2) + "\n");
    return passed === 7 ? 0 : 1;
  }
  if (passed === 7) {
    process.stdout.write(
      styleText("\n7/7 verified\n", color, "mint")
    );
    return 0;
  }
  const firstFail = verified.checks.find((c) => c.ok !== true);
  process.stdout.write(
    styleText(
      `
Failed at check ${firstFail?.id ?? "?"}: ${firstFail?.detail ?? "unknown error"}
`,
      color,
      "error"
    )
  );
  return 1;
}

// src/cli/env.ts
function parseFlags(argv) {
  const flags = {
    json: false,
    quiet: false,
    noIntro: false,
    help: false,
    version: false,
    force: false,
    positionals: []
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--json") flags.json = true;
    else if (arg === "--quiet" || arg === "-q") flags.quiet = true;
    else if (arg === "--no-intro") flags.noIntro = true;
    else if (arg === "--help" || arg === "-h") flags.help = true;
    else if (arg === "--version" || arg === "-v") flags.version = true;
    else if (arg === "--force") flags.force = true;
    else if (arg === "--rpc" && argv[i + 1]) flags.rpc = argv[++i];
    else if (arg === "--address" && argv[i + 1]) flags.address = argv[++i];
    else if (arg === "--keys" && argv[i + 1]) flags.keys = argv[++i];
    else if (arg === "--rest" && argv[i + 1]) flags.rest = argv[++i];
    else if (arg === "--out" && argv[i + 1]) flags.out = argv[++i];
    else if (!arg.startsWith("-")) flags.positionals.push(arg);
  }
  return flags;
}
function resolveConfig(flags) {
  const dotEnv = loadDotEnv();
  const env = (key) => process.env[key] ?? dotEnv[key];
  return {
    rpcUrl: flags.rpc ?? env("KAGE_RPC_URL") ?? DIANA_DEFAULT_EVM_RPC,
    restUrl: flags.rest ?? env("KAGE_REST_URL") ?? DIANA_DEFAULT_REST,
    settlementAddress: flags.address ?? env("KAGE_SETTLEMENT_ADDRESS"),
    keysFile: flags.keys ?? env("KAGE_KEYS_FILE") ?? "./keys.json",
    accountAddress: env("KAGE_ACCOUNT_ADDRESS"),
    json: flags.json,
    quiet: flags.quiet,
    noIntro: flags.noIntro
  };
}

// src/cli/index.ts
function printHelp() {
  process.stdout.write(`kage v${SDK_VERSION} \u2014 Post-quantum rollup SDK & CLI

Usage:
  kage                              Eclipse intro + environment overview
  kage doctor                       Check Node, RPC, chain 9800, PQ key, contract
  kage keygen [--out keys.json]     Generate ML-DSA-87 + ML-KEM-1024 keypair
  kage register-key                 Register PQ key on Diana
  kage mandate create|show|revoke   Manage spending mandates
  kage verify <receipt.json>        Verify a task receipt (7 checks)

Flags:
  --json                            Machine-readable JSON output
  --quiet, -q                       Suppress non-essential output
  --no-intro                        Skip eclipse animation
  --rpc <url>                       Override EVM RPC URL
  --address <settlement>            Override KageSettlement address
  --keys <file>                     Override keys file path
  -h, --help                        Show help
  -v, --version                     Show version
`);
}
function printCommandHeader(cmd, color) {
  const glyph = styleText("\u25D0", color, "violet");
  const ver = styleText(`v${SDK_VERSION}`, color, "dim");
  process.stdout.write(`${glyph} kage ${cmd} ${ver}

`);
}
async function main() {
  const flags = parseFlags(process.argv.slice(2));
  const config = resolveConfig(flags);
  const color = detectColorLevel({ json: config.json });
  if (flags.version) {
    process.stdout.write(`${SDK_VERSION}
`);
    return;
  }
  if (flags.help) {
    printHelp();
    return;
  }
  const [command, ...rest] = flags.positionals;
  if (!command) {
    await runHome(config);
    return;
  }
  if (!config.json && !config.quiet) {
    printCommandHeader(command, color);
  }
  let code = 0;
  switch (command) {
    case "doctor":
      code = await runDoctor(config, color);
      break;
    case "keygen":
      code = await runKeygen(
        config,
        { out: flags.out, force: flags.force },
        color
      );
      break;
    case "register-key":
      code = await runRegisterKey(config, color);
      break;
    case "mandate":
      code = await runMandate(rest[0], rest.slice(1), config, color);
      break;
    case "verify":
      code = await runVerify(rest[0], config, color);
      break;
    default:
      process.stderr.write(`Unknown command: ${command}

`);
      printHelp();
      code = 1;
  }
  process.exitCode = code;
}
main().catch((err) => {
  if (err instanceof KageError) {
    process.stderr.write(`Error [${err.code}]: ${err.message}
`);
    if (err.hint) {
      process.stderr.write(`Hint: ${err.hint}
`);
    }
  } else {
    process.stderr.write(
      `Error: ${err instanceof Error ? err.message : String(err)}
`
    );
  }
  process.exitCode = 1;
});
//# sourceMappingURL=index.js.map