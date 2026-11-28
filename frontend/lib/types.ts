export type Recipient = {
  label: string;
  address: string;
};

export type Mandate = {
  id: string;
  userKey: string;
  agentKey: string;
  asset: string;
  recipients: Recipient[];
  perTxCap: number;
  totalCap: number;
  validFrom: number;
  expiresAt: number;
  revokedAt?: number;
  deposit: number;
  spent: number;
};

export type CreateMandateInput = {
  agentKey: string;
  recipients: Recipient[];
  perTxCap: number;
  totalCap: number;
  expiresInHours: number;
  asset?: string;
};

export type Violation = "V1" | "V2" | "V3" | "V4" | "V5" | "V6";

export const VIOLATION_LABELS: Record<Violation, string> = {
  V1: "Not signed by the agent",
  V2: "Recipient not approved",
  V3: "Payment over the per-payment cap",
  V4: "Total budget exceeded",
  V5: "Replay or wrong running total",
  V6: "Mandate expired or revoked",
};

export type ActionLeaf = {
  mandateId: string;
  seq: number;
  recipient: string;
  recipientLabel?: string;
  amount: number;
  spentAfter: number;
  prevLeafHash: string;
  taskRef: string;
  agentSig: string;
  hash: string;
  violation?: Violation | null;
};

export type BatchHeader = {
  no: number;
  headerHash: string;
  actionRoot: string;
  leafCount: number;
  ciphertextHash: string;
  submittedAt: number;
  windowEndsAt: number;
};

export type Batch = BatchHeader & {
  status: "pending" | "final" | "rejected";
  txHash: string;
  leaves: ActionLeaf[];
  violation?: Violation;
  violatingLeafSeq?: number;
};

export type Alert = {
  id: string;
  at: number;
  kind:
    | "batch-submitted"
    | "breach-proven"
    | "slashed"
    | "finalized"
    | "withdrawn";
  batchNo: number;
  violation?: Violation;
  txHash: string;
  text: string;
};

export type ReceiptCheck = {
  id: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  label: string;
  ok: boolean | null;
};

export const RECEIPT_CHECK_LABELS: readonly string[] = [
  "Mandate signature verified",
  "Batch signature verified",
  "Actions included in batch",
  "Ciphertext hash matches",
  "Challenge window closed clean",
  "Batch final",
  "Withdrawals paid",
];

export type Receipt = {
  taskRef: string;
  mandateId: string;
  batchNo: number;
  leafHashes: string[];
  txHashes: string[];
  checks: ReceiptCheck[];
};

export type PlannedAction = {
  recipientLabel: string;
  recipientAddress: string;
  amount: number;
  violation: Violation | null;
  checkLabel: string;
};

export type KageState = {
  mode: "mock" | "live";
  chainId: number;
  walletConnected: boolean;
  walletAddress: string | null;
  mandate: Mandate | null;
  batches: Batch[];
  alerts: Alert[];
  receipts: Receipt[];
  lastCiphertextHash: string | null;
  demoRunning: boolean;
  liveNotice: string | null;
};
