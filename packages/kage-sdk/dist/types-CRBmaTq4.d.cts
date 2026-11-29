type Hex = `0x${string}`;
type Address = Hex;
interface PqPublicKey {
    alg: "ML-DSA-87";
    bytes: Uint8Array;
}
interface PqSecretKey {
    alg: "ML-DSA-87";
    bytes: Uint8Array;
    publicKey?: Uint8Array;
}
type PqMode = "real" | "mock";
interface PqSignature {
    alg: "ML-DSA-87";
    bytes: Uint8Array;
}
interface KemPublicKey {
    alg: "ML-KEM-1024";
    bytes: Uint8Array;
}
interface KemSecretKey {
    alg: "ML-KEM-1024";
    bytes: Uint8Array;
    publicKey?: Uint8Array;
}
interface KeyBundle {
    dsa: {
        publicKey: PqPublicKey;
        secretKey: PqSecretKey;
    };
    kem: {
        publicKey: KemPublicKey;
        secretKey: KemSecretKey;
    };
}
interface MandateInput {
    userKey: PqPublicKey;
    agentKey: PqPublicKey;
    asset: Address;
    recipients: Address[];
    perTxCap: bigint;
    totalCap: bigint;
    validFrom: bigint;
    expiresAt: bigint;
}
interface Mandate extends MandateInput {
}
interface SignedMandate extends Mandate {
    id: Hex;
    userSig: PqSignature;
}
interface Revocation {
    mandateId: Hex;
    revokedAt: bigint;
}
interface SignedRevocation extends Revocation {
    userSig: PqSignature;
}
interface ActionLeaf {
    mandateId: Hex;
    seq: bigint;
    recipient: Address;
    amount: bigint;
    spentAfter: bigint;
    prevLeafHash: Hex;
    taskRef: Hex;
}
interface SignedLeaf extends ActionLeaf {
    agentSig: PqSignature;
    hash: Hex;
}
interface SignedLeafJSON {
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
interface BatchPayload {
    batchNo: string;
    leaves: SignedLeafJSON[];
    agentKeys: Record<string, Hex>;
}
interface BatchHeader {
    batchNo: bigint;
    prevHeaderHash: Hex;
    actionRoot: Hex;
    leafCount: number;
    ciphertextHash: Hex;
    submittedAt: bigint;
}
interface SignedBatch {
    header: BatchHeader;
    headerHash: Hex;
    operatorSig: PqSignature;
    leaves: SignedLeaf[];
}
type ViolationCode = "V1" | "V2" | "V3" | "V4" | "V5" | "V6";
interface Violation {
    code: ViolationCode;
    leafIndex: number;
    secondLeafIndex?: number;
    reason: string;
}
interface ChallengeArgs {
    batchNo: bigint;
    violationCode: ViolationCode;
    leafIndex: number;
    leaf: SignedLeaf;
    proof: Hex[];
    secondLeafIndex?: number;
    secondLeaf?: SignedLeaf;
    secondProof?: Hex[];
}
interface SealedEnvelope {
    version: 1;
    alg: "ML-KEM-1024+AES-256-GCM";
    bytes: Uint8Array;
}
interface ReceiptCheck {
    id: 1 | 2 | 3 | 4 | 5 | 6 | 7;
    label: string;
    ok: boolean | null;
    detail?: string;
    txHash?: Hex;
}
interface Receipt {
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
interface TxResult {
    hash: Hex;
    wait(): Promise<{
        transactionHash: Hex;
        blockNumber: bigint;
        status: "success" | "reverted";
    }>;
}

export type { Address as A, BatchHeader as B, ChallengeArgs as C, Hex as H, KeyBundle as K, Mandate as M, PqPublicKey as P, Revocation as R, SignedLeaf as S, TxResult as T, ViolationCode as V, ActionLeaf as a, PqSignature as b, SignedLeafJSON as c, PqMode as d, PqSecretKey as e, MandateInput as f, SignedMandate as g, SignedRevocation as h, SignedBatch as i, Violation as j, SealedEnvelope as k, KemPublicKey as l, KemSecretKey as m, ReceiptCheck as n, Receipt as o, BatchPayload as p };
