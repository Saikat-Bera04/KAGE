import { V as ViolationCode, H as Hex, A as Address, S as SignedLeaf, P as PqPublicKey, B as BatchHeader, a as ActionLeaf, M as Mandate, R as Revocation, b as PqSignature, c as SignedLeafJSON, K as KeyBundle, d as PqMode, e as PqSecretKey, f as MandateInput, g as SignedMandate, h as SignedRevocation, i as SignedBatch, j as Violation, C as ChallengeArgs, k as SealedEnvelope, l as KemPublicKey, m as KemSecretKey, T as TxResult, n as ReceiptCheck, o as Receipt } from './types-CRBmaTq4.cjs';
export { p as BatchPayload } from './types-CRBmaTq4.cjs';
import * as _qorechain_sdk from '@qorechain/sdk';
import { openEvmWindowMsg, ensurePqcRegistered, EvmWindow } from '@qorechain/sdk';
import * as _cosmjs_proto_signing from '@cosmjs/proto-signing';
import { PublicClient, Account } from 'viem';

declare const SDK_VERSION = "0.1.0";
declare const DIANA_CHAIN_ID = 9800;
declare const DIANA_COSMOS_CHAIN_ID = "qorechain-diana";
declare const DIANA_DEFAULT_EVM_RPC = "https://evm-testnet.qore.host";
declare const DIANA_DEFAULT_REST = "https://api-testnet.qore.host";
declare const DIANA_DEFAULT_RPC = "https://rpc-testnet.qore.host";
declare const EXPLORER_BASE_URL = "https://explore.qore.network";
declare const ML_DSA_87_PUBLIC_KEY_LENGTH = 2592;
declare const ML_DSA_87_SECRET_KEY_LENGTH = 4896;
declare const ML_DSA_87_SIGNATURE_LENGTH = 4627;
declare const ML_KEM_1024_PUBLIC_KEY_LENGTH = 1568;
declare const ML_KEM_1024_SECRET_KEY_LENGTH = 3168;
declare const ZERO_BYTES32: Hex;
declare const ZERO_ADDRESS: Hex;
declare const MAX_MANDATE_RECIPIENTS = 8;
declare const DEFAULT_CHALLENGE_WINDOW_SECONDS = 3600n;
declare const QORESEA_PURPOSE_BATCH = "kage-batch-v1";
declare const QORESEA_PURPOSE_TASK = "kage-task-v1";
declare const VIOLATION_LABELS: Record<ViolationCode, string>;
declare const RECEIPT_CHECK_LABELS: readonly [
    string,
    string,
    string,
    string,
    string,
    string,
    string
];

type KageErrorCode = "VALIDATION_ERROR" | "SEAL_ERROR" | "SIGNATURE_ERROR" | "TX_ERROR" | "NETWORK_ERROR" | "NOT_READY";
declare class KageError extends Error {
    readonly code: KageErrorCode;
    readonly hint?: string;
    constructor(code: KageErrorCode, message: string, hint?: string);
}
declare class KageValidationError extends KageError {
    readonly field?: string;
    constructor(message: string, field?: string, hint?: string);
}
declare class KageSealError extends KageError {
    constructor(message: string, hint?: string);
}
declare class KageSignatureError extends KageError {
    constructor(message: string, hint?: string);
}
declare class KageTxError extends KageError {
    readonly txHash?: string;
    readonly reason?: string;
    constructor(message: string, opts?: {
        txHash?: string;
        reason?: string;
        hint?: string;
    });
}
declare class KageNetworkError extends KageError {
    constructor(message: string, hint?: string);
}
declare class NotReadyError extends KageError {
    constructor(message: string, hint?: string);
}

declare const MANDATE_TYPEHASH: Hex;
declare const REVOCATION_TYPEHASH: Hex;
declare const LEAF_TYPEHASH: Hex;
declare const SIGNED_LEAF_TYPEHASH: Hex;
declare const BATCH_HEADER_TYPEHASH: Hex;
declare const DOMAIN_TYPEHASH: Hex;
interface SigningDomain {
    chainId?: number | bigint;
    settlementAddress?: Address;
}
declare function hashBytes(bytes: Uint8Array): Hex;
declare function hashRecipients(recipients: readonly Address[]): Hex;
declare function encodeMandateStructHash(m: Mandate): Hex;
declare function encodeRevocationStructHash(r: Revocation): Hex;
declare function encodeLeafStructHash(leaf: ActionLeaf): Hex;
declare function encodeSignedLeafHash(leaf: ActionLeaf, agentSig: PqSignature): Hex;
declare function encodeBatchHeaderStructHash(header: BatchHeader): Hex;
declare function signingDigest(structHash: Hex, domain?: SigningDomain): Hex;
declare function toHexBytes(bytes: Uint8Array): Hex;
declare function fromHexBytes(hex: Hex): Uint8Array;
declare function serializeJson(value: unknown, space?: number): string;
declare function parseBigIntField(value: string | number | bigint): bigint;
declare function parseBytesField(value: string | Uint8Array): Uint8Array;
declare function encodeSignedLeafJson(leaf: SignedLeaf): SignedLeafJSON;
declare function decodeSignedLeaf(raw: unknown): SignedLeaf;
declare function encodeBatchPayload(payload: {
    batchNo: bigint;
    leaves: SignedLeaf[];
    agentKeys: Record<string, Hex>;
}): Uint8Array;
declare function decodeBatchPayload(bytes: Uint8Array): {
    batchNo: bigint;
    leaves: SignedLeaf[];
    agentKeys: Record<string, PqPublicKey>;
};
declare function encodeBatchAad(batchNo: bigint, prevHeaderHash: Hex): Uint8Array;

declare function qoreBuildOpenEvmWindowMsg(params: Parameters<typeof openEvmWindowMsg>[0]): _cosmjs_proto_signing.EncodeObject;
declare function qoreEnsurePqcRegistered(txClient: Parameters<typeof ensurePqcRegistered>[0], opts: Parameters<typeof ensurePqcRegistered>[1]): Promise<_qorechain_sdk.EnsurePqcRegisteredResult>;
declare function qoreToEvmAddress(qorAddress: string): string;
declare function qoreToQorAddress(evmAddress: string): string;

declare function setPqMode(mode: PqMode): void;
declare function getPqMode(): PqMode;
declare function mockSign(digest: Hex | Uint8Array, publicKey: PqPublicKey | Uint8Array): PqSignature;
declare function mockVerify(digest: Hex | Uint8Array, signature: PqSignature | Uint8Array, publicKey: PqPublicKey | Uint8Array): boolean;
declare function generateKeys(): Promise<KeyBundle>;
declare function sign(digest: Hex | Uint8Array, secretKey: PqSecretKey | Uint8Array, opts?: {
    hedged?: boolean;
    mode?: PqMode;
    publicKey?: PqPublicKey | Uint8Array;
}): PqSignature;
declare function verify(digest: Hex | Uint8Array, signature: PqSignature | Uint8Array, publicKey: PqPublicKey | Uint8Array, opts?: {
    mode?: PqMode;
}): boolean;
declare function keyStatus(address: string, opts?: {
    restUrl?: string;
    fetch?: typeof globalThis.fetch;
}): Promise<"registered" | "not-registered">;
declare function registerKey(txClient: Parameters<typeof qoreEnsurePqcRegistered>[0], opts: Parameters<typeof qoreEnsurePqcRegistered>[1]): Promise<_qorechain_sdk.EnsurePqcRegisteredResult>;
declare function getEvmWindowStatus(address: string, opts?: {
    restUrl?: string;
    fetch?: typeof globalThis.fetch;
}): Promise<EvmWindow>;
declare function ensureEvmWindow(opts: {
    address: string;
    restUrl?: string;
    fetch?: typeof globalThis.fetch;
    openWindow?: (msg: ReturnType<typeof qoreBuildOpenEvmWindowMsg>) => Promise<unknown>;
    windowParams?: Parameters<typeof qoreBuildOpenEvmWindowMsg>[0];
}): Promise<EvmWindow>;

declare function buildMandate(input: MandateInput): Mandate;
declare function hashMandate(mandate: Mandate): Hex;
declare function signMandate(mandate: Mandate, userSecretKey: PqSecretKey | Uint8Array, domain?: SigningDomain): Promise<SignedMandate>;
declare function verifyMandate(signedMandate: SignedMandate, domain?: SigningDomain): Promise<boolean>;
declare function buildRevocation(mandateId: Hex, at: bigint): Revocation;
declare function signRevocation(revocation: Revocation, userSecretKey: PqSecretKey | Uint8Array, domain?: SigningDomain): Promise<SignedRevocation>;
declare function verifyRevocation(signedRevocation: SignedRevocation, mandate: Mandate, domain?: SigningDomain): Promise<boolean>;

interface NextLeafParams {
    recipient: Address;
    amount: bigint;
    taskRef: Hex;
}
declare function nextLeaf(prev: SignedLeaf | null, mandate: Mandate | SignedMandate, params: NextLeafParams): ActionLeaf;
declare function hashLeaf(leaf: ActionLeaf): Hex;
declare function signLeaf(leaf: ActionLeaf, agentSecretKey: PqSecretKey | Uint8Array, domain?: SigningDomain): Promise<SignedLeaf>;
declare function verifyLeafSig(leaf: SignedLeaf, agentKey: PqPublicKey, domain?: SigningDomain): boolean;

declare function hashPair(a: Hex, b: Hex): Hex;
interface MerkleTree {
    readonly leaves: readonly Hex[];
    readonly root: Hex;
    proof(index: number): Hex[];
}
declare function buildTree(leafHashes: readonly Hex[]): MerkleTree;
declare function verifyProof(leafHash: Hex, proof: readonly Hex[], root: Hex): boolean;

interface BuildBatchInput {
    batchNo: bigint;
    prevHeaderHash?: Hex;
    leaves: SignedLeaf[];
    ciphertextHash: Hex;
    submittedAt: bigint;
}
declare function buildBatch(input: BuildBatchInput): BatchHeader;
declare function hashHeader(header: BatchHeader): Hex;
declare function signBatch(header: BatchHeader, leaves: SignedLeaf[], operatorSecretKey: PqSecretKey | Uint8Array, domain?: SigningDomain): Promise<SignedBatch>;
declare function verifyBatchSig(batch: SignedBatch, operatorKey: PqPublicKey, domain?: SigningDomain): boolean;

declare function checkV1(leaf: SignedLeaf, mandate: Mandate | SignedMandate, domain?: SigningDomain): boolean;
declare function checkV2(leaf: SignedLeaf, mandate: Mandate | SignedMandate): boolean;
declare function checkV3(leaf: SignedLeaf, mandate: Mandate | SignedMandate): boolean;
declare function checkV4(leaf: SignedLeaf, mandate: Mandate | SignedMandate): boolean;
declare function checkV5(prev: SignedLeaf | null, leaf: SignedLeaf): boolean;
declare function checkV6(_leaf: SignedLeaf, mandate: Mandate | SignedMandate, submittedAt: bigint, revokedAt?: bigint): boolean;
interface MandateHistory {
    lastLeafByMandate?: Map<Hex, SignedLeaf> | Record<string, SignedLeaf>;
    revokedAtByMandate?: Map<Hex, bigint> | Record<string, bigint>;
    domain?: SigningDomain;
}
declare function checkBatch(batch: SignedBatch, mandates: Map<Hex, Mandate | SignedMandate> | Record<string, Mandate | SignedMandate>, history?: MandateHistory): Violation[];
declare function buildChallenge(violation: Violation, batch: SignedBatch): ChallengeArgs;

declare function sealFor(members: KemPublicKey[], plaintext: Uint8Array, aad: Uint8Array, opts?: {
    chainId?: string;
    purpose?: string;
}): Promise<SealedEnvelope>;
declare function openEnvelope(env: SealedEnvelope | Uint8Array, memberSecretKey: KemSecretKey | Uint8Array, aad: Uint8Array, opts?: {
    chainId?: string;
    purpose?: string;
}): Promise<Uint8Array>;
declare function sealTask(text: string, agentKemKey: KemPublicKey, aad?: Uint8Array): Promise<SealedEnvelope>;
declare function openTask(env: SealedEnvelope | Uint8Array, agentKemSecretKey: KemSecretKey | Uint8Array, aad?: Uint8Array): Promise<string>;
declare function ciphertextHash(env: SealedEnvelope | Uint8Array): Hex;
declare function fetchKemPublicKey(address: string, opts?: {
    restUrl?: string;
    fetch?: typeof globalThis.fetch;
}): Promise<KemPublicKey | null>;

interface TxOptions {
    gasPrice?: bigint;
    nonce?: number;
}
interface SubmitBatchOptions extends TxOptions {
    operatorKey?: PqPublicKey;
    ciphertext?: Uint8Array;
}
interface DryRunResult {
    ok: boolean;
    errorName?: string;
    reason?: string;
}
type SettlementEvent = {
    eventName: "MandateRegistered";
    blockNumber: bigint;
    logIndex: number;
    txHash: Hex;
    mandateId: Hex;
    asset: Address;
} | {
    eventName: "MandateRevoked";
    blockNumber: bigint;
    logIndex: number;
    txHash: Hex;
    mandateId: Hex;
    revokedAt: bigint;
} | {
    eventName: "OperatorBonded";
    blockNumber: bigint;
    logIndex: number;
    txHash: Hex;
    operator: Address;
    amount: bigint;
} | {
    eventName: "BatchSubmitted";
    blockNumber: bigint;
    logIndex: number;
    txHash: Hex;
    batchNo: bigint;
    headerHash: Hex;
    actionRoot: Hex;
    ciphertextHash: Hex;
} | {
    eventName: "CiphertextPosted";
    blockNumber: bigint;
    logIndex: number;
    txHash: Hex;
    batchNo: bigint;
    ciphertextHash: Hex;
    ciphertext: Hex;
} | {
    eventName: "BatchRejected" | "BatchChallenged";
    blockNumber: bigint;
    logIndex: number;
    txHash: Hex;
    batchNo: bigint;
    violationCode: number;
    leafIndex: number;
} | {
    eventName: "OperatorSlashed";
    blockNumber: bigint;
    logIndex: number;
    txHash: Hex;
    operator: Address;
    batchNo: bigint;
    amount: bigint;
} | {
    eventName: "BatchFinalized";
    blockNumber: bigint;
    logIndex: number;
    txHash: Hex;
    batchNo: bigint;
    headerHash: Hex;
} | {
    eventName: "Withdrawn";
    blockNumber: bigint;
    logIndex: number;
    txHash: Hex;
    batchNo: bigint;
    leafHash: Hex;
    recipient: Address;
    amount: bigint;
};
interface KageClientConfig {
    rpcUrl?: string;
    settlementAddress: Address;
    chainId?: number;
    account?: Account | Address;
}
interface OnChainMandate {
    userKey: Hex;
    agentKey: Hex;
    asset: Address;
    recipients: readonly Address[];
    perTxCap: bigint;
    totalCap: bigint;
    validFrom: bigint;
    expiresAt: bigint;
    revokedAt: bigint;
    active: boolean;
}
interface OnChainBatch {
    batchNo: bigint;
    prevHeaderHash: Hex;
    actionRoot: Hex;
    leafCount: number;
    ciphertextHash: Hex;
    submittedAt: bigint;
    headerHash: Hex;
    operator: Address;
    challenged: boolean;
    finalized: boolean;
    challengeDeadline: bigint;
}
interface WatchCallbacks {
    onBatchSubmitted?: (event: {
        batchNo: bigint;
        headerHash: Hex;
        actionRoot: Hex;
        ciphertextHash: Hex;
        txHash: Hex;
    }) => void;
    onChallenged?: (event: {
        batchNo: bigint;
        violationCode: number;
        leafIndex: number;
        txHash: Hex;
    }) => void;
    onSlashed?: (event: {
        operator: Address;
        batchNo: bigint;
        amount: bigint;
        txHash: Hex;
    }) => void;
    onFinalized?: (event: {
        batchNo: bigint;
        headerHash: Hex;
        txHash: Hex;
    }) => void;
    onWithdrawn?: (event: {
        batchNo: bigint;
        leafHash: Hex;
        recipient: Address;
        amount: bigint;
        txHash: Hex;
    }) => void;
    pollingIntervalMs?: number;
}
declare function explorerTx(hash: Hex): string;
declare function explorerAddress(addr: Address): string;
interface KageClient {
    readonly chainId: number;
    readonly rpcUrl: string;
    readonly settlementAddress: Address;
    readonly publicClient: PublicClient;
    getMandate(mandateId: Hex): Promise<OnChainMandate>;
    getBatch(batchNo: bigint): Promise<OnChainBatch>;
    isLeafPaid(leafHash: Hex): Promise<boolean>;
    challengeWindow(): Promise<bigint>;
    getHead(): Promise<{
        batchNo: bigint;
        headerHash: Hex;
    }>;
    getOperatorBond(operator: Address): Promise<{
        bond: bigint;
        minBond: bigint;
    }>;
    getBatchCiphertext(batchNo: bigint, opts?: {
        fromBlock?: bigint;
        toBlock?: bigint;
    }): Promise<Uint8Array | null>;
    scanEvents(opts: {
        fromBlock: bigint;
        toBlock?: bigint;
        chunkSize?: bigint;
    }): Promise<SettlementEvent[]>;
    dryRunChallenge(args: ChallengeArgs): Promise<DryRunResult>;
    registerMandate(mandate: SignedMandate): Promise<TxResult>;
    revokeMandate(revocation: SignedRevocation): Promise<TxResult>;
    bondOperator(amountWei: bigint): Promise<TxResult>;
    submitBatch(batch: SignedBatch, opts?: SubmitBatchOptions): Promise<TxResult>;
    challengeViolation(args: ChallengeArgs, txOpts?: TxOptions): Promise<TxResult>;
    finalize(batchNo: bigint, txOpts?: TxOptions): Promise<TxResult>;
    withdraw(batchNo: bigint, leafIndex: number, leaf: SignedLeaf, proof: Hex[], txOpts?: TxOptions): Promise<TxResult>;
    reclaim(mandateId: Hex): Promise<TxResult>;
    watch(callbacks: WatchCallbacks): () => void;
}
declare function createKageClient(config: KageClientConfig): KageClient;

interface ReceiptChainReader {
    getMandate(mandateId: Hex): Promise<OnChainMandate>;
    getBatch(batchNo: bigint): Promise<OnChainBatch>;
    isLeafPaid(leafHash: Hex): Promise<boolean>;
}
interface VerifyReceiptOptions {
    onCheck?: (check: ReceiptCheck) => void;
    mandate?: SignedMandate;
    batch?: SignedBatch;
    operatorKey?: PqPublicKey;
    expectedCiphertextHash?: Hex;
    nowSeconds?: bigint;
}
declare function buildReceipt(taskRef: Hex, batch: SignedBatch, txs: Receipt["txHashes"] & {
    mandateId?: Hex;
}): Receipt;
declare function verifyReceipt(receipt: Receipt, client: ReceiptChainReader, opts?: VerifyReceiptOptions): Promise<Receipt>;

interface DoctorCheck {
    name: string;
    ok: boolean;
    detail: string;
    fix?: string;
}
interface DoctorOptions {
    rpcUrl: string;
    restUrl: string;
    chainId?: number;
    settlementAddress?: Address;
    accountAddress?: string;
    pqMode?: PqMode;
    requireEvmWindow?: boolean;
    requireRegisteredPqKey?: boolean;
}
declare function runDoctorChecks(opts: DoctorOptions): Promise<DoctorCheck[]>;

declare const KageSettlementAbi: readonly [{
    readonly type: "function";
    readonly name: "challengeWindow";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly name: "";
        readonly type: "uint256";
    }];
    readonly stateMutability: "view";
}, {
    readonly type: "function";
    readonly name: "registerMandate";
    readonly inputs: readonly [{
        readonly name: "mandate";
        readonly type: "tuple";
        readonly components: readonly [{
            readonly name: "userKey";
            readonly type: "bytes";
        }, {
            readonly name: "agentKey";
            readonly type: "bytes";
        }, {
            readonly name: "asset";
            readonly type: "address";
        }, {
            readonly name: "recipients";
            readonly type: "address[]";
        }, {
            readonly name: "perTxCap";
            readonly type: "uint256";
        }, {
            readonly name: "totalCap";
            readonly type: "uint256";
        }, {
            readonly name: "validFrom";
            readonly type: "uint64";
        }, {
            readonly name: "expiresAt";
            readonly type: "uint64";
        }];
    }, {
        readonly name: "userSig";
        readonly type: "bytes";
    }];
    readonly outputs: readonly [{
        readonly name: "mandateId";
        readonly type: "bytes32";
    }];
    readonly stateMutability: "nonpayable";
}, {
    readonly type: "function";
    readonly name: "revokeMandate";
    readonly inputs: readonly [{
        readonly name: "mandateId";
        readonly type: "bytes32";
    }, {
        readonly name: "revokedAt";
        readonly type: "uint64";
    }, {
        readonly name: "userSig";
        readonly type: "bytes";
    }];
    readonly outputs: readonly [];
    readonly stateMutability: "nonpayable";
}, {
    readonly type: "function";
    readonly name: "bondOperator";
    readonly inputs: readonly [];
    readonly outputs: readonly [];
    readonly stateMutability: "payable";
}, {
    readonly type: "function";
    readonly name: "submitBatch";
    readonly inputs: readonly [{
        readonly name: "header";
        readonly type: "tuple";
        readonly components: readonly [{
            readonly name: "batchNo";
            readonly type: "uint64";
        }, {
            readonly name: "prevHeaderHash";
            readonly type: "bytes32";
        }, {
            readonly name: "actionRoot";
            readonly type: "bytes32";
        }, {
            readonly name: "leafCount";
            readonly type: "uint32";
        }, {
            readonly name: "ciphertextHash";
            readonly type: "bytes32";
        }, {
            readonly name: "submittedAt";
            readonly type: "uint64";
        }];
    }, {
        readonly name: "operatorSig";
        readonly type: "bytes";
    }];
    readonly outputs: readonly [{
        readonly name: "headerHash";
        readonly type: "bytes32";
    }];
    readonly stateMutability: "nonpayable";
}, {
    readonly type: "function";
    readonly name: "challengeViolation";
    readonly inputs: readonly [{
        readonly name: "batchNo";
        readonly type: "uint64";
    }, {
        readonly name: "violationCode";
        readonly type: "uint8";
    }, {
        readonly name: "leafIndex";
        readonly type: "uint32";
    }, {
        readonly name: "leafBytes";
        readonly type: "bytes";
    }, {
        readonly name: "proof";
        readonly type: "bytes32[]";
    }, {
        readonly name: "secondLeafBytes";
        readonly type: "bytes";
    }, {
        readonly name: "secondProof";
        readonly type: "bytes32[]";
    }];
    readonly outputs: readonly [];
    readonly stateMutability: "nonpayable";
}, {
    readonly type: "function";
    readonly name: "finalize";
    readonly inputs: readonly [{
        readonly name: "batchNo";
        readonly type: "uint64";
    }];
    readonly outputs: readonly [];
    readonly stateMutability: "nonpayable";
}, {
    readonly type: "function";
    readonly name: "withdraw";
    readonly inputs: readonly [{
        readonly name: "batchNo";
        readonly type: "uint64";
    }, {
        readonly name: "leafIndex";
        readonly type: "uint32";
    }, {
        readonly name: "leafBytes";
        readonly type: "bytes";
    }, {
        readonly name: "proof";
        readonly type: "bytes32[]";
    }];
    readonly outputs: readonly [];
    readonly stateMutability: "nonpayable";
}, {
    readonly type: "function";
    readonly name: "reclaim";
    readonly inputs: readonly [{
        readonly name: "mandateId";
        readonly type: "bytes32";
    }];
    readonly outputs: readonly [];
    readonly stateMutability: "nonpayable";
}, {
    readonly type: "function";
    readonly name: "getMandate";
    readonly inputs: readonly [{
        readonly name: "mandateId";
        readonly type: "bytes32";
    }];
    readonly outputs: readonly [{
        readonly name: "";
        readonly type: "tuple";
        readonly components: readonly [{
            readonly name: "userKey";
            readonly type: "bytes";
        }, {
            readonly name: "agentKey";
            readonly type: "bytes";
        }, {
            readonly name: "asset";
            readonly type: "address";
        }, {
            readonly name: "recipients";
            readonly type: "address[]";
        }, {
            readonly name: "perTxCap";
            readonly type: "uint256";
        }, {
            readonly name: "totalCap";
            readonly type: "uint256";
        }, {
            readonly name: "validFrom";
            readonly type: "uint64";
        }, {
            readonly name: "expiresAt";
            readonly type: "uint64";
        }, {
            readonly name: "revokedAt";
            readonly type: "uint64";
        }, {
            readonly name: "active";
            readonly type: "bool";
        }];
    }];
    readonly stateMutability: "view";
}, {
    readonly type: "function";
    readonly name: "getBatch";
    readonly inputs: readonly [{
        readonly name: "batchNo";
        readonly type: "uint64";
    }];
    readonly outputs: readonly [{
        readonly name: "";
        readonly type: "tuple";
        readonly components: readonly [{
            readonly name: "batchNo";
            readonly type: "uint64";
        }, {
            readonly name: "prevHeaderHash";
            readonly type: "bytes32";
        }, {
            readonly name: "actionRoot";
            readonly type: "bytes32";
        }, {
            readonly name: "leafCount";
            readonly type: "uint32";
        }, {
            readonly name: "ciphertextHash";
            readonly type: "bytes32";
        }, {
            readonly name: "submittedAt";
            readonly type: "uint64";
        }, {
            readonly name: "headerHash";
            readonly type: "bytes32";
        }, {
            readonly name: "operator";
            readonly type: "address";
        }, {
            readonly name: "challenged";
            readonly type: "bool";
        }, {
            readonly name: "finalized";
            readonly type: "bool";
        }, {
            readonly name: "challengeDeadline";
            readonly type: "uint64";
        }];
    }];
    readonly stateMutability: "view";
}, {
    readonly type: "function";
    readonly name: "isLeafPaid";
    readonly inputs: readonly [{
        readonly name: "leafHash";
        readonly type: "bytes32";
    }];
    readonly outputs: readonly [{
        readonly name: "";
        readonly type: "bool";
    }];
    readonly stateMutability: "view";
}, {
    readonly type: "function";
    readonly name: "latestBatchNo";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly name: "";
        readonly type: "uint64";
    }];
    readonly stateMutability: "view";
}, {
    readonly type: "function";
    readonly name: "minBond";
    readonly inputs: readonly [];
    readonly outputs: readonly [{
        readonly name: "";
        readonly type: "uint256";
    }];
    readonly stateMutability: "view";
}, {
    readonly type: "function";
    readonly name: "operatorBond";
    readonly inputs: readonly [{
        readonly name: "operator";
        readonly type: "address";
    }];
    readonly outputs: readonly [{
        readonly name: "";
        readonly type: "uint256";
    }];
    readonly stateMutability: "view";
}, {
    readonly type: "event";
    readonly name: "MandateRegistered";
    readonly inputs: readonly [{
        readonly name: "mandateId";
        readonly type: "bytes32";
        readonly indexed: true;
    }, {
        readonly name: "asset";
        readonly type: "address";
        readonly indexed: true;
    }];
}, {
    readonly type: "event";
    readonly name: "MandateRevoked";
    readonly inputs: readonly [{
        readonly name: "mandateId";
        readonly type: "bytes32";
        readonly indexed: true;
    }, {
        readonly name: "revokedAt";
        readonly type: "uint64";
        readonly indexed: false;
    }];
}, {
    readonly type: "event";
    readonly name: "OperatorBonded";
    readonly inputs: readonly [{
        readonly name: "operator";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "amount";
        readonly type: "uint256";
        readonly indexed: false;
    }];
}, {
    readonly type: "event";
    readonly name: "BatchSubmitted";
    readonly inputs: readonly [{
        readonly name: "batchNo";
        readonly type: "uint64";
        readonly indexed: true;
    }, {
        readonly name: "headerHash";
        readonly type: "bytes32";
        readonly indexed: true;
    }, {
        readonly name: "actionRoot";
        readonly type: "bytes32";
        readonly indexed: false;
    }, {
        readonly name: "ciphertextHash";
        readonly type: "bytes32";
        readonly indexed: false;
    }];
}, {
    readonly type: "event";
    readonly name: "CiphertextPosted";
    readonly inputs: readonly [{
        readonly name: "batchNo";
        readonly type: "uint64";
        readonly indexed: true;
    }, {
        readonly name: "ciphertextHash";
        readonly type: "bytes32";
        readonly indexed: false;
    }, {
        readonly name: "ciphertext";
        readonly type: "bytes";
        readonly indexed: false;
    }];
}, {
    readonly type: "event";
    readonly name: "BatchRejected";
    readonly inputs: readonly [{
        readonly name: "batchNo";
        readonly type: "uint64";
        readonly indexed: true;
    }, {
        readonly name: "violationCode";
        readonly type: "uint8";
        readonly indexed: false;
    }, {
        readonly name: "leafIndex";
        readonly type: "uint32";
        readonly indexed: false;
    }];
}, {
    readonly type: "event";
    readonly name: "BatchChallenged";
    readonly inputs: readonly [{
        readonly name: "batchNo";
        readonly type: "uint64";
        readonly indexed: true;
    }, {
        readonly name: "violationCode";
        readonly type: "uint8";
        readonly indexed: false;
    }, {
        readonly name: "leafIndex";
        readonly type: "uint32";
        readonly indexed: false;
    }];
}, {
    readonly type: "event";
    readonly name: "OperatorSlashed";
    readonly inputs: readonly [{
        readonly name: "operator";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "batchNo";
        readonly type: "uint64";
        readonly indexed: true;
    }, {
        readonly name: "amount";
        readonly type: "uint256";
        readonly indexed: false;
    }];
}, {
    readonly type: "event";
    readonly name: "BatchFinalized";
    readonly inputs: readonly [{
        readonly name: "batchNo";
        readonly type: "uint64";
        readonly indexed: true;
    }, {
        readonly name: "headerHash";
        readonly type: "bytes32";
        readonly indexed: true;
    }];
}, {
    readonly type: "event";
    readonly name: "Withdrawn";
    readonly inputs: readonly [{
        readonly name: "batchNo";
        readonly type: "uint64";
        readonly indexed: true;
    }, {
        readonly name: "leafHash";
        readonly type: "bytes32";
        readonly indexed: true;
    }, {
        readonly name: "recipient";
        readonly type: "address";
        readonly indexed: true;
    }, {
        readonly name: "amount";
        readonly type: "uint256";
        readonly indexed: false;
    }];
}];

export { ActionLeaf, Address, BATCH_HEADER_TYPEHASH, BatchHeader, type BuildBatchInput, ChallengeArgs, DEFAULT_CHALLENGE_WINDOW_SECONDS, DIANA_CHAIN_ID, DIANA_COSMOS_CHAIN_ID, DIANA_DEFAULT_EVM_RPC, DIANA_DEFAULT_REST, DIANA_DEFAULT_RPC, DOMAIN_TYPEHASH, type DoctorCheck, type DoctorOptions, type DryRunResult, EXPLORER_BASE_URL, Hex, type KageClient, type KageClientConfig, KageError, type KageErrorCode, KageNetworkError, KageSealError, KageSettlementAbi, KageSignatureError, KageTxError, KageValidationError, KemPublicKey, KemSecretKey, KeyBundle, LEAF_TYPEHASH, MANDATE_TYPEHASH, MAX_MANDATE_RECIPIENTS, ML_DSA_87_PUBLIC_KEY_LENGTH, ML_DSA_87_SECRET_KEY_LENGTH, ML_DSA_87_SIGNATURE_LENGTH, ML_KEM_1024_PUBLIC_KEY_LENGTH, ML_KEM_1024_SECRET_KEY_LENGTH, Mandate, type MandateHistory, MandateInput, type MerkleTree, type NextLeafParams, NotReadyError, type OnChainBatch, type OnChainMandate, PqMode, PqPublicKey, PqSecretKey, PqSignature, QORESEA_PURPOSE_BATCH, QORESEA_PURPOSE_TASK, RECEIPT_CHECK_LABELS, REVOCATION_TYPEHASH, Receipt, type ReceiptChainReader, ReceiptCheck, Revocation, SDK_VERSION, SIGNED_LEAF_TYPEHASH, SealedEnvelope, type SettlementEvent, SignedBatch, SignedLeaf, SignedLeafJSON, SignedMandate, SignedRevocation, type SigningDomain, type SubmitBatchOptions, type TxOptions, TxResult, VIOLATION_LABELS, type VerifyReceiptOptions, Violation, ViolationCode, type WatchCallbacks, ZERO_ADDRESS, ZERO_BYTES32, buildBatch, buildChallenge, buildMandate, buildReceipt, buildRevocation, buildTree, checkBatch, checkV1, checkV2, checkV3, checkV4, checkV5, checkV6, ciphertextHash, createKageClient, decodeBatchPayload, decodeSignedLeaf, encodeBatchAad, encodeBatchHeaderStructHash, encodeBatchPayload, encodeLeafStructHash, encodeMandateStructHash, encodeRevocationStructHash, encodeSignedLeafHash, encodeSignedLeafJson, ensureEvmWindow, explorerAddress, explorerTx, fetchKemPublicKey, fromHexBytes, generateKeys, getEvmWindowStatus, getPqMode, hashBytes, hashHeader, hashLeaf, hashMandate, hashPair, hashRecipients, keyStatus, mockSign, mockVerify, nextLeaf, openEnvelope, openTask, parseBigIntField, parseBytesField, qoreToEvmAddress, qoreToQorAddress, registerKey, runDoctorChecks, sealFor, sealTask, serializeJson, setPqMode, sign, signBatch, signLeaf, signMandate, signRevocation, signingDigest, toHexBytes, verify, verifyBatchSig, verifyLeafSig, verifyMandate, verifyProof, verifyReceipt, verifyRevocation };
