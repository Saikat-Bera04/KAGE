import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import {
  decodeSignedLeaf,
  encodeSignedLeafJson,
  ZERO_BYTES32,
  type BatchHeader,
  type Hex,
  type SignedLeaf,
  type SignedLeafJSON,
  type ViolationCode,
} from "@kage/sdk";

export interface QueuedLeaf {
  leaf: SignedLeaf;
  agentKey: Hex;
  queuedAt: number;
}

export interface RejectedLeafRecord {
  leaf: SignedLeaf;
  agentKey: Hex;
  reason: string;
  at: number;
}

export interface StoredBatch {
  batchNo: bigint;
  header: BatchHeader;
  headerHash: Hex;
  operatorSig: Hex;
  leaves: SignedLeaf[];
  agentKeys: Record<string, Hex>;
  ciphertextHash: Hex;
  status: "pending" | "final" | "rejected";
  windowEndsAt: bigint;
  submitTxHash: Hex;
  finalizeTxHash?: Hex;
  withdrawalTxs: Hex[];
  receiptWritten: boolean;
  violationCode?: ViolationCode;
  violatingLeafHash?: Hex;
}

export type EvilMode = null | "include-unchecked" | "replay" | "overspend";

export interface OperatorState {
  lastSyncedBlock: bigint;
  head: { batchNo: bigint; headerHash: Hex };
  stopped: boolean;
  queue: QueuedLeaf[];
  rejectedAtIntake: RejectedLeafRecord[];
  held: QueuedLeaf[];
  tips: Record<string, SignedLeaf>;
  confirmedTips: Record<string, SignedLeaf>;
  mandateTxHashes: Record<string, Hex>;
  batches: Record<string, StoredBatch>;
  seenLeafHashes: Record<string, boolean>;
  seenEvents: Record<string, boolean>;
  lastPaidLeaf: { leaf: SignedLeaf; agentKey: Hex } | null;
  evilNextBatch: EvilMode;
}

interface SerializedQueuedLeaf {
  leaf: SignedLeafJSON;
  agentKey: Hex;
  queuedAt: number;
}

interface SerializedBatch {
  batchNo: string;
  header: {
    batchNo: string;
    prevHeaderHash: Hex;
    actionRoot: Hex;
    leafCount: number;
    ciphertextHash: Hex;
    submittedAt: string;
  };
  headerHash: Hex;
  operatorSig: Hex;
  leaves: SignedLeafJSON[];
  agentKeys: Record<string, Hex>;
  ciphertextHash: Hex;
  status: "pending" | "final" | "rejected";
  windowEndsAt: string;
  submitTxHash: Hex;
  finalizeTxHash?: Hex;
  withdrawalTxs: Hex[];
  receiptWritten: boolean;
  violationCode?: ViolationCode;
  violatingLeafHash?: Hex;
}

interface SerializedOperatorState {
  lastSyncedBlock: string;
  head: { batchNo: string; headerHash: Hex };
  stopped: boolean;
  queue: SerializedQueuedLeaf[];
  rejectedAtIntake: Array<{
    leaf: SignedLeafJSON;
    agentKey: Hex;
    reason: string;
    at: number;
  }>;
  held: SerializedQueuedLeaf[];
  tips: Record<string, SignedLeafJSON>;
  confirmedTips: Record<string, SignedLeafJSON>;
  mandateTxHashes: Record<string, Hex>;
  batches: Record<string, SerializedBatch>;
  seenLeafHashes: Record<string, boolean>;
  seenEvents: Record<string, boolean>;
  lastPaidLeaf: { leaf: SignedLeafJSON; agentKey: Hex } | null;
  evilNextBatch: EvilMode;
}

export function createEmptyOperatorState(deployBlock = 0n): OperatorState {
  return {
    lastSyncedBlock: deployBlock,
    head: { batchNo: 0n, headerHash: ZERO_BYTES32 },
    stopped: false,
    queue: [],
    rejectedAtIntake: [],
    held: [],
    tips: {},
    confirmedTips: {},
    mandateTxHashes: {},
    batches: {},
    seenLeafHashes: {},
    seenEvents: {},
    lastPaidLeaf: null,
    evilNextBatch: null,
  };
}

function serializeState(state: OperatorState): SerializedOperatorState {
  const tips: Record<string, SignedLeafJSON> = {};
  for (const [k, v] of Object.entries(state.tips)) {
    tips[k] = encodeSignedLeafJson(v);
  }
  const confirmedTips: Record<string, SignedLeafJSON> = {};
  for (const [k, v] of Object.entries(state.confirmedTips)) {
    confirmedTips[k] = encodeSignedLeafJson(v);
  }
  const batches: Record<string, SerializedBatch> = {};
  for (const [k, b] of Object.entries(state.batches)) {
    batches[k] = {
      batchNo: b.batchNo.toString(10),
      header: {
        batchNo: b.header.batchNo.toString(10),
        prevHeaderHash: b.header.prevHeaderHash,
        actionRoot: b.header.actionRoot,
        leafCount: b.header.leafCount,
        ciphertextHash: b.header.ciphertextHash,
        submittedAt: b.header.submittedAt.toString(10),
      },
      headerHash: b.headerHash,
      operatorSig: b.operatorSig,
      leaves: b.leaves.map(encodeSignedLeafJson),
      agentKeys: b.agentKeys,
      ciphertextHash: b.ciphertextHash,
      status: b.status,
      windowEndsAt: b.windowEndsAt.toString(10),
      submitTxHash: b.submitTxHash,
      finalizeTxHash: b.finalizeTxHash,
      withdrawalTxs: b.withdrawalTxs,
      receiptWritten: b.receiptWritten,
      violationCode: b.violationCode,
      violatingLeafHash: b.violatingLeafHash,
    };
  }
  return {
    lastSyncedBlock: state.lastSyncedBlock.toString(10),
    head: {
      batchNo: state.head.batchNo.toString(10),
      headerHash: state.head.headerHash,
    },
    stopped: state.stopped,
    queue: state.queue.map((q) => ({
      leaf: encodeSignedLeafJson(q.leaf),
      agentKey: q.agentKey,
      queuedAt: q.queuedAt,
    })),
    rejectedAtIntake: state.rejectedAtIntake.map((r) => ({
      leaf: encodeSignedLeafJson(r.leaf),
      agentKey: r.agentKey,
      reason: r.reason,
      at: r.at,
    })),
    held: state.held.map((h) => ({
      leaf: encodeSignedLeafJson(h.leaf),
      agentKey: h.agentKey,
      queuedAt: h.queuedAt,
    })),
    tips,
    confirmedTips,
    mandateTxHashes: state.mandateTxHashes,
    batches,
    seenLeafHashes: state.seenLeafHashes,
    seenEvents: state.seenEvents,
    lastPaidLeaf: state.lastPaidLeaf
      ? {
          leaf: encodeSignedLeafJson(state.lastPaidLeaf.leaf),
          agentKey: state.lastPaidLeaf.agentKey,
        }
      : null,
    evilNextBatch: state.evilNextBatch,
  };
}

function deserializeState(raw: SerializedOperatorState): OperatorState {
  const tips: Record<string, SignedLeaf> = {};
  for (const [k, v] of Object.entries(raw.tips ?? {})) {
    tips[k] = decodeSignedLeaf(v);
  }
  const confirmedTips: Record<string, SignedLeaf> = {};
  for (const [k, v] of Object.entries(raw.confirmedTips ?? {})) {
    confirmedTips[k] = decodeSignedLeaf(v);
  }
  const batches: Record<string, StoredBatch> = {};
  for (const [k, b] of Object.entries(raw.batches ?? {})) {
    batches[k] = {
      batchNo: BigInt(b.batchNo),
      header: {
        batchNo: BigInt(b.header.batchNo),
        prevHeaderHash: b.header.prevHeaderHash,
        actionRoot: b.header.actionRoot,
        leafCount: b.header.leafCount,
        ciphertextHash: b.header.ciphertextHash,
        submittedAt: BigInt(b.header.submittedAt),
      },
      headerHash: b.headerHash,
      operatorSig: b.operatorSig,
      leaves: b.leaves.map(decodeSignedLeaf),
      agentKeys: b.agentKeys ?? {},
      ciphertextHash: b.ciphertextHash,
      status: b.status,
      windowEndsAt: BigInt(b.windowEndsAt),
      submitTxHash: b.submitTxHash,
      finalizeTxHash: b.finalizeTxHash,
      withdrawalTxs: b.withdrawalTxs ?? [],
      receiptWritten: Boolean(b.receiptWritten),
      violationCode: b.violationCode,
      violatingLeafHash: b.violatingLeafHash,
    };
  }
  return {
    lastSyncedBlock: BigInt(raw.lastSyncedBlock ?? "0"),
    head: {
      batchNo: BigInt(raw.head?.batchNo ?? "0"),
      headerHash: raw.head?.headerHash ?? ZERO_BYTES32,
    },
    stopped: Boolean(raw.stopped),
    queue: (raw.queue ?? []).map((q) => ({
      leaf: decodeSignedLeaf(q.leaf),
      agentKey: q.agentKey,
      queuedAt: q.queuedAt,
    })),
    rejectedAtIntake: (raw.rejectedAtIntake ?? []).map((r) => ({
      leaf: decodeSignedLeaf(r.leaf),
      agentKey: r.agentKey,
      reason: r.reason,
      at: r.at,
    })),
    held: (raw.held ?? []).map((h) => ({
      leaf: decodeSignedLeaf(h.leaf),
      agentKey: h.agentKey,
      queuedAt: h.queuedAt,
    })),
    tips,
    confirmedTips,
    mandateTxHashes: raw.mandateTxHashes ?? {},
    batches,
    seenLeafHashes: raw.seenLeafHashes ?? {},
    seenEvents: raw.seenEvents ?? {},
    lastPaidLeaf: raw.lastPaidLeaf
      ? {
          leaf: decodeSignedLeaf(raw.lastPaidLeaf.leaf),
          agentKey: raw.lastPaidLeaf.agentKey,
        }
      : null,
    evilNextBatch: raw.evilNextBatch ?? null,
  };
}

export class OperatorStore {
  readonly filePath: string;
  state: OperatorState;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(dataDir: string, deployBlock = 0n) {
    this.filePath = resolve(dataDir, "operator-state.json");
    this.state = createEmptyOperatorState(deployBlock);
  }

  async load(): Promise<void> {
    if (!existsSync(this.filePath)) {
      await this.save();
      return;
    }
    const content = await readFile(this.filePath, "utf8");
    const parsed = JSON.parse(content) as SerializedOperatorState;
    this.state = deserializeState(parsed);
  }

  async save(): Promise<void> {
    const payload = JSON.stringify(serializeState(this.state), null, 2) + "\n";
    this.writeChain = this.writeChain.then(async () => {
      await mkdir(dirname(this.filePath), { recursive: true });
      const tmpPath = `${this.filePath}.tmp`;
      await writeFile(tmpPath, payload, "utf8");
      await rename(tmpPath, this.filePath);
    });
    return this.writeChain;
  }

  reset(deployBlock = 0n): Promise<void> {
    this.state = createEmptyOperatorState(deployBlock);
    return this.save();
  }
}
