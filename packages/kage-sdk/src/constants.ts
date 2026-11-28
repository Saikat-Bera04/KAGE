import type { Hex, ViolationCode } from "./types.js";

export const SDK_VERSION = "0.1.0";

export const DIANA_CHAIN_ID = 9800;
export const DIANA_COSMOS_CHAIN_ID = "qorechain-diana";
export const DIANA_DEFAULT_EVM_RPC = "https://evm-testnet.qore.host";
export const DIANA_DEFAULT_REST = "https://api-testnet.qore.host";
export const DIANA_DEFAULT_RPC = "https://rpc-testnet.qore.host";
export const EXPLORER_BASE_URL = "https://explore.qore.network";

export const ML_DSA_87_PUBLIC_KEY_LENGTH = 2592;
export const ML_DSA_87_SECRET_KEY_LENGTH = 4896;
export const ML_DSA_87_SIGNATURE_LENGTH = 4627;

export const ML_KEM_1024_PUBLIC_KEY_LENGTH = 1568;
export const ML_KEM_1024_SECRET_KEY_LENGTH = 3168;

export const ZERO_BYTES32: Hex =
  "0x0000000000000000000000000000000000000000000000000000000000000000";

export const ZERO_ADDRESS: Hex = "0x0000000000000000000000000000000000000000";

export const MAX_MANDATE_RECIPIENTS = 8;
export const DEFAULT_CHALLENGE_WINDOW_SECONDS = 3600n;
export const QORESEA_PURPOSE_BATCH = "kage-batch-v1";
export const QORESEA_PURPOSE_TASK = "kage-task-v1";

export const VIOLATION_LABELS: Record<ViolationCode, string> = {
  V1: "Invalid agent ML-DSA-87 signature",
  V2: "Recipient not permitted by mandate",
  V3: "Amount exceeds per-transaction cap",
  V4: "Cumulative spent exceeds total cap",
  V5: "Broken leaf sequence or hash chain",
  V6: "Mandate expired, not yet valid, or revoked",
};

export const RECEIPT_CHECK_LABELS: readonly [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
] = [
  "Mandate signature verified",
  "Batch signature verified",
  "Actions included in batch",
  "Ciphertext hash matches",
  "Challenge window closed clean",
  "Batch final",
  "Withdrawals paid",
];
