export type Hex = `0x${string}`;
export type Address = Hex;

export interface PqPublicKey {
  alg: "ML-DSA-87";
  bytes: Uint8Array; // 2,592 bytes
}

export interface PqSecretKey {
  alg: "ML-DSA-87";
  bytes: Uint8Array; // 4,896 bytes
  publicKey?: Uint8Array; // optional 2,592 bytes (needed for PQ_MODE=mock)
}

export type PqMode = "real" | "mock";

export interface PqSignature {
  alg: "ML-DSA-87";
  bytes: Uint8Array; // 4,627 bytes
}

export interface KemPublicKey {
  alg: "ML-KEM-1024";
  bytes: Uint8Array; // 1,568 bytes
}

export interface KemSecretKey {
  alg: "ML-KEM-1024";
  bytes: Uint8Array; // 3,168 bytes
  publicKey?: Uint8Array; // optional 1,568 bytes
}

export interface KeyBundle {
  dsa: {
    publicKey: PqPublicKey;
    secretKey: PqSecretKey;
  };
  kem: {
    publicKey: KemPublicKey;
    secretKey: KemSecretKey;
  };
}

export interface MandateInput {
  userKey: PqPublicKey;
  agentKey: PqPublicKey;
  asset: Address;
  recipients: Address[]; // 1..8, no duplicates
  perTxCap: bigint; // token base units
  totalCap: bigint;
  validFrom: bigint; // unix seconds
  expiresAt: bigint;
}

export interface Mandate extends MandateInput {}

export interface SignedMandate extends Mandate {
  id: Hex;
  userSig: PqSignature;
}

export interface Revocation {
  mandateId: Hex;
  revokedAt: bigint;
}

export interface SignedRevocation extends Revocation {
  userSig: PqSignature;
}

export interface ActionLeaf {
  mandateId: Hex;
  seq: bigint; // starts at 1, +1 per mandate
  recipient: Address;
  amount: bigint;
  spentAfter: bigint; // running total after this payment
  prevLeafHash: Hex; // 0x00…00 for seq 1
  taskRef: Hex; // hash of the sealed task
}

export interface SignedLeaf extends ActionLeaf {
  agentSig: PqSignature;
  hash: Hex;
}

export interface SignedLeafJSON {
  mandateId: Hex;
  seq: string;
  recipient: Address;
  amount: string;
  spentAfter: string;
  prevLeafHash: Hex;
  taskRef: Hex;
  agentSig: Hex;
  hash: Hex;
}

export interface BatchPayload {
  batchNo: string;
  leaves: SignedLeafJSON[];
  agentKeys: Record<string, Hex>;
}

export interface BatchHeader {
  batchNo: bigint;
  prevHeaderHash: Hex;
  actionRoot: Hex;
  leafCount: number;
  ciphertextHash: Hex;
  submittedAt: bigint;
}

export interface SignedBatch {
  header: BatchHeader;
  headerHash: Hex;
  operatorSig: PqSignature;
  leaves: SignedLeaf[];
}

export type ViolationCode = "V1" | "V2" | "V3" | "V4" | "V5" | "V6";

export interface Violation {
  code: ViolationCode;
  leafIndex: number;
  secondLeafIndex?: number;
  reason: string;
}

export interface ChallengeArgs {
  batchNo: bigint;
  violationCode: ViolationCode;
  leafIndex: number;
  leaf: SignedLeaf;
  proof: Hex[];
  /** Agent key for `leaf`; resolved from the mandate's registration when omitted. */
  agentKey?: PqPublicKey;
  secondLeafIndex?: number;
  secondLeaf?: SignedLeaf;
  secondProof?: Hex[];
  /** Batch holding `secondLeaf` (defaults to `batchNo`, i.e. the same batch). */
  secondBatchNo?: bigint;
  secondAgentKey?: PqPublicKey;
}

export interface SealedEnvelope {
  version: 1;
  alg: "ML-KEM-1024+AES-256-GCM";
  bytes: Uint8Array;
}

export interface ReceiptCheck {
  id: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  label: string;
  ok: boolean | null;
  detail?: string;
  txHash?: Hex;
}

export interface Receipt {
  version: 1;
  taskRef: Hex;
  mandateId: Hex;
  batchNo: bigint;
  leafHashes: Hex[];
  txHashes: {
    mandate: Hex;
    batch: Hex;
    finalize?: Hex;
    withdrawals: Hex[];
  };
  checks: ReceiptCheck[];
}

export interface TxResult {
  hash: Hex;
  wait(): Promise<{
    transactionHash: Hex;
    blockNumber: bigint;
    status: "success" | "reverted";
  }>;
}
