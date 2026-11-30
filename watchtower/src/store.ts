import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import {
  decodeSignedLeaf,
  encodeSignedLeafJson,
  parseBytesField,
  toHexBytes,
  type Address,
  type BatchHeader,
  type Hex,
  type OnChainMandate,
  type SignedLeaf,
  type SignedLeafJSON,
  type ViolationCode,
} from "@kage/sdk";

export type AlertKind =
  | "batch-submitted"
  | "breach-proven"
  | "slashed"
  | "finalized"
  | "withdrawn"
  | "invalid-payload"
  /** A rule break was found off-chain but no challenge the contract accepts exists. */
  | "breach-unprovable";

export interface WatchtowerAlert {
  id: string;
  at: number;
  kind: AlertKind;
  batchNo: number;
  violation?: ViolationCode;
  txHash: Hex;
  text: string;
}

export interface WatchedBatch {
  batchNo: bigint;
  header: BatchHeader;
  headerHash: Hex;
  operator: Address;
  status: "pending" | "final" | "rejected";
  windowEndsAt: bigint;
  submitTxHash: Hex;
  member: boolean;
  inspected: boolean;
  invalidPayload?: boolean;
  leaves: SignedLeaf[];
  agentKeys: Record<string, Hex>;
  challengeTxHash?: Hex;
  finalizeTxHash?: Hex;
}

const MANDATE_BIGINT_FIELDS = [
  "perTxCap",
  "totalCap",
  "validFrom",
  "expiresAt",
  "revokedAt",
  "deposited",
  "paid",
] as const;

type SerializedMandateCache = Omit<
  OnChainMandate,
  (typeof MANDATE_BIGINT_FIELDS)[number] | "recipients"
> & { recipients: Address[] } & Record<(typeof MANDATE_BIGINT_FIELDS)[number], string>;

function serializeMandate(m: OnChainMandate): SerializedMandateCache {
  const out = { ...m, recipients: [...m.recipients] } as unknown as Record<string, unknown>;
  for (const f of MANDATE_BIGINT_FIELDS) out[f] = (m[f] ?? 0n).toString(10);
  return out as SerializedMandateCache;
}

function deserializeMandate(raw: SerializedMandateCache): OnChainMandate {
  const out = { ...raw } as unknown as Record<string, unknown>;
  for (const f of MANDATE_BIGINT_FIELDS) out[f] = BigInt(raw[f] ?? "0");
  return out as unknown as OnChainMandate;
}

interface SerializedWatchedBatch {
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
  operator: Address;
  status: "pending" | "final" | "rejected";
  windowEndsAt: string;
  submitTxHash: Hex;
  member: boolean;
  inspected: boolean;
  invalidPayload?: boolean;
  leaves: SignedLeafJSON[];
  agentKeys: Record<string, Hex>;
  challengeTxHash?: Hex;
  finalizeTxHash?: Hex;
}

export interface WatchtowerState {
  lastSyncedBlock: bigint;
  batches: Record<string, WatchedBatch>;
  mandates: Record<string, OnChainMandate>;
  revokedAtByMandate: Record<string, bigint>;
  leafHistoryByMandate: Record<string, SignedLeaf[]>;
  alerts: WatchtowerAlert[];
  seenEvents: Record<string, boolean>;
}

interface SerializedWatchtowerState {
  lastSyncedBlock: string;
  batches: Record<string, SerializedWatchedBatch>;
  mandates: Record<string, SerializedMandateCache>;
  revokedAtByMandate: Record<string, string>;
  leafHistoryByMandate: Record<string, SignedLeafJSON[]>;
  alerts: WatchtowerAlert[];
  seenEvents: Record<string, boolean>;
}

export function createEmptyWatchtowerState(deployBlock = 0n): WatchtowerState {
  return {
    lastSyncedBlock: deployBlock,
    batches: {},
    mandates: {},
    revokedAtByMandate: {},
    leafHistoryByMandate: {},
    alerts: [],
    seenEvents: {},
  };
}

function serializeState(state: WatchtowerState): SerializedWatchtowerState {
  const batches: Record<string, SerializedWatchedBatch> = {};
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
      operator: b.operator,
      status: b.status,
      windowEndsAt: b.windowEndsAt.toString(10),
      submitTxHash: b.submitTxHash,
      member: b.member,
      inspected: b.inspected,
      invalidPayload: b.invalidPayload,
      leaves: b.leaves.map(encodeSignedLeafJson),
      agentKeys: b.agentKeys,
      challengeTxHash: b.challengeTxHash,
      finalizeTxHash: b.finalizeTxHash,
    };
  }
  const mandates: Record<string, SerializedMandateCache> = {};
  for (const [k, m] of Object.entries(state.mandates)) {
    mandates[k] = serializeMandate(m);
  }
  const revokedAtByMandate: Record<string, string> = {};
  for (const [k, v] of Object.entries(state.revokedAtByMandate)) {
    revokedAtByMandate[k] = v.toString(10);
  }
  const leafHistoryByMandate: Record<string, SignedLeafJSON[]> = {};
  for (const [k, leaves] of Object.entries(state.leafHistoryByMandate)) {
    leafHistoryByMandate[k] = leaves.map(encodeSignedLeafJson);
  }
  return {
    lastSyncedBlock: state.lastSyncedBlock.toString(10),
    batches,
    mandates,
    revokedAtByMandate,
    leafHistoryByMandate,
    alerts: state.alerts,
    seenEvents: state.seenEvents,
  };
}

function deserializeState(raw: SerializedWatchtowerState): WatchtowerState {
  const batches: Record<string, WatchedBatch> = {};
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
      operator: b.operator,
      status: b.status,
      windowEndsAt: BigInt(b.windowEndsAt),
      submitTxHash: b.submitTxHash,
      member: b.member,
      inspected: b.inspected,
      invalidPayload: b.invalidPayload,
      leaves: (b.leaves ?? []).map(decodeSignedLeaf),
      agentKeys: b.agentKeys ?? {},
      challengeTxHash: b.challengeTxHash,
      finalizeTxHash: b.finalizeTxHash,
    };
  }
  const mandates: Record<string, OnChainMandate> = {};
  for (const [k, m] of Object.entries(raw.mandates ?? {})) {
    mandates[k] = deserializeMandate(m);
  }
  const revokedAtByMandate: Record<string, bigint> = {};
  for (const [k, v] of Object.entries(raw.revokedAtByMandate ?? {})) {
    revokedAtByMandate[k] = BigInt(v);
  }
  const leafHistoryByMandate: Record<string, SignedLeaf[]> = {};
  for (const [k, leaves] of Object.entries(raw.leafHistoryByMandate ?? {})) {
    leafHistoryByMandate[k] = leaves.map(decodeSignedLeaf);
  }
  return {
    lastSyncedBlock: BigInt(raw.lastSyncedBlock ?? "0"),
    batches,
    mandates,
    revokedAtByMandate,
    leafHistoryByMandate,
    alerts: raw.alerts ?? [],
    seenEvents: raw.seenEvents ?? {},
  };
}

export function onChainMandateToSdkMandate(m: OnChainMandate) {
  return {
    userKey: { alg: "ML-DSA-87" as const, bytes: parseBytesField(m.userKey) },
    agentKey: { alg: "ML-DSA-87" as const, bytes: parseBytesField(m.agentKey) },
    asset: m.asset,
    recipients: [...m.recipients],
    perTxCap: m.perTxCap,
    totalCap: m.totalCap,
    validFrom: m.validFrom,
    expiresAt: m.expiresAt,
  };
}

export { toHexBytes };

export class WatchtowerStore {
  readonly filePath: string;
  state: WatchtowerState;
  private writeChain: Promise<void> = Promise.resolve();
  private alertListeners = new Set<(alert: WatchtowerAlert) => void>();

  constructor(dataDir: string, deployBlock = 0n) {
    this.filePath = resolve(dataDir, "watchtower-state.json");
    this.state = createEmptyWatchtowerState(deployBlock);
  }

  async load(): Promise<void> {
    if (!existsSync(this.filePath)) {
      await this.save();
      return;
    }
    const content = await readFile(this.filePath, "utf8");
    const parsed = JSON.parse(content) as SerializedWatchtowerState;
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

  pushAlert(alert: Omit<WatchtowerAlert, "id" | "at">): WatchtowerAlert {
    const full: WatchtowerAlert = {
      ...alert,
      id: `${alert.txHash}:${alert.kind}:${alert.batchNo}:${Date.now()}`,
      at: Date.now(),
    };
    this.state.alerts = [full, ...this.state.alerts].slice(0, 500);
    for (const listener of this.alertListeners) {
      listener(full);
    }
    return full;
  }

  subscribeAlerts(cb: (alert: WatchtowerAlert) => void): () => void {
    this.alertListeners.add(cb);
    return () => {
      this.alertListeners.delete(cb);
    };
  }
}
