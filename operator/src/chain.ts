import { privateKeyToAccount } from "viem/accounts";
import {
  createKageClient,
  decodeBatchPayload,
  encodeBatchAad,
  openEnvelope,
  parseBytesField,
  type Address,
  type Hex,
  type KageClient,
  type KeyBundle,
  type Mandate,
  type OnChainMandate,
  type SettlementEvent,
} from "@kage/sdk";
import type { OperatorConfig } from "./config.js";
import type { Logger } from "./log.js";
import type { OperatorStore } from "./store.js";

export interface CachedMandate {
  onChain: OnChainMandate;
  sdk: Mandate;
  fetchedAt: number;
}

export class OperatorChain {
  readonly client: KageClient;
  readonly operatorAddress: Address;
  private mandateCache = new Map<string, CachedMandate>();

  constructor(config: OperatorConfig) {
    const account = privateKeyToAccount(config.privateKey);
    this.operatorAddress = account.address;
    this.client = createKageClient({
      rpcUrl: config.rpcUrl,
      chainId: config.chainId,
      settlementAddress: config.settlementAddress,
      account,
      deployBlock: config.deployBlock,
    });
  }

  async getMandateCached(
    mandateId: Hex,
    ttlMs = 30_000,
  ): Promise<CachedMandate | null> {
    const key = mandateId.toLowerCase();
    const hit = this.mandateCache.get(key);
    if (hit && Date.now() - hit.fetchedAt < ttlMs) {
      return hit;
    }
    const onChain = await this.client.getMandate(mandateId);
    if (!onChain || onChain.userKey === "0x" || onChain.agentKey === "0x") {
      return null;
    }
    const sdk: Mandate = {
      userKey: {
        alg: "ML-DSA-87",
        bytes: parseBytesField(onChain.userKey),
      },
      agentKey: {
        alg: "ML-DSA-87",
        bytes: parseBytesField(onChain.agentKey),
      },
      asset: onChain.asset,
      recipients: [...onChain.recipients],
      perTxCap: onChain.perTxCap,
      totalCap: onChain.totalCap,
      validFrom: onChain.validFrom,
      expiresAt: onChain.expiresAt,
    };
    const entry: CachedMandate = { onChain, sdk, fetchedAt: Date.now() };
    this.mandateCache.set(key, entry);
    return entry;
  }

  invalidateMandate(mandateId: Hex): void {
    this.mandateCache.delete(mandateId.toLowerCase());
  }

  async rebuildFromChain(
    store: OperatorStore,
    keys: KeyBundle,
    fromBlock: bigint,
    log: Logger,
  ): Promise<void> {
    const events = await this.client.scanEvents({ fromBlock });
    await this.applyEvents(events, store, keys, log, true);
  }

  async applyEvents(
    events: SettlementEvent[],
    store: OperatorStore,
    keys: KeyBundle,
    log: Logger,
    isCatchup = false,
  ): Promise<{ finalizedBatches: bigint[] }> {
    const finalizedBatches: bigint[] = [];
    let dirty = false;

    for (const ev of events) {
      const evKey = `${ev.txHash}:${ev.logIndex}`;
      if (store.state.seenEvents[evKey]) continue;
      store.state.seenEvents[evKey] = true;
      dirty = true;

      if (ev.blockNumber > store.state.lastSyncedBlock) {
        store.state.lastSyncedBlock = ev.blockNumber;
      }

      if (ev.eventName === "MandateRegistered") {
        store.state.mandateTxHashes[ev.mandateId.toLowerCase()] = ev.txHash;
      } else if (ev.eventName === "MandateRevoked") {
        this.invalidateMandate(ev.mandateId);
      } else if (ev.eventName === "BatchSubmitted") {
        const key = ev.batchNo.toString(10);
        if (ev.batchNo > store.state.head.batchNo) {
          store.state.head = { batchNo: ev.batchNo, headerHash: ev.headerHash };
        }
        // Batch numbers are reused after a rejection resets the head.
        archiveReplacedBatch(store, key, ev.headerHash);
        if (!store.state.batches[key]) {
          const onChain = await this.client.getBatch(ev.batchNo);
          let leaves = [] as Awaited<
            ReturnType<typeof decodeBatchPayload>
          >["leaves"];
          const agentKeys: Record<string, Hex> = {};
          const ct = await this.client.getBatchCiphertext(ev.batchNo, {
            fromBlock: ev.blockNumber,
            toBlock: ev.blockNumber,
          });
          if (ct) {
            try {
              const aad = encodeBatchAad(ev.batchNo, onChain.prevHeaderHash);
              const plain = await openEnvelope(ct, keys.kem.secretKey, aad);
              const decoded = decodeBatchPayload(plain);
              leaves = decoded.leaves;
              for (const [mId, pk] of Object.entries(decoded.agentKeys)) {
                agentKeys[mId] = `0x${Buffer.from(pk.bytes).toString("hex")}`;
              }
            } catch {
              // not a member or unreadable during catch-up
            }
          }
          store.state.batches[key] = {
            batchNo: ev.batchNo,
            header: {
              batchNo: onChain.batchNo,
              prevHeaderHash: onChain.prevHeaderHash,
              actionRoot: onChain.actionRoot,
              leafCount: onChain.leafCount,
              ciphertextHash: onChain.ciphertextHash,
              submittedAt: onChain.submittedAt,
            },
            headerHash: onChain.headerHash,
            operatorSig: "0x",
            leaves,
            agentKeys,
            ciphertextHash: onChain.ciphertextHash,
            status: onChain.challenged
              ? "rejected"
              : onChain.finalized
                ? "final"
                : "pending",
            windowEndsAt: onChain.challengeDeadline,
            submitTxHash: ev.txHash,
            withdrawalTxs: [],
            receiptWritten: false,
          };
          for (const l of leaves) {
            store.state.seenLeafHashes[l.hash.toLowerCase()] = true;
            if (!onChain.challenged) {
              store.state.tips[l.mandateId.toLowerCase()] = l;
              store.state.confirmedTips[l.mandateId.toLowerCase()] = l;
            }
          }
        }
      } else if (ev.eventName === "BatchRejected") {
        this.handleRejection(
          store,
          ev.batchNo,
          `V${ev.violationCode}` as `V${1 | 2 | 3 | 4 | 5 | 6}`,
          ev.leafHash,
          log,
          isCatchup,
        );
      } else if (ev.eventName === "OperatorSlashed") {
        store.state.stopped = true;
        if (!isCatchup) {
          log.breach(
            `batch #${ev.batchNo} rejected · operator slashed ${Number(ev.amount) / 1e18} QOR`,
          );
        }
      } else if (ev.eventName === "BatchFinalized") {
        const key = ev.batchNo.toString(10);
        const batch = store.state.batches[key];
        if (batch) {
          batch.status = "final";
          batch.finalizeTxHash = ev.txHash;
          for (const l of batch.leaves) {
            store.state.confirmedTips[l.mandateId.toLowerCase()] = l;
          }
        }
        finalizedBatches.push(ev.batchNo);
      }
    }

    if (dirty) {
      await store.save();
    }
    return { finalizedBatches };
  }

  private handleRejection(
    store: OperatorStore,
    batchNo: bigint,
    violationCode: `V${1 | 2 | 3 | 4 | 5 | 6}`,
    leafHash: Hex,
    log: Logger,
    isCatchup: boolean,
  ): void {
    store.state.stopped = true;
    const rejectedKey = batchNo.toString(10);
    const rejectedBatch = store.state.batches[rejectedKey];
    const leafIndex =
      rejectedBatch?.leaves.findIndex(
        (l) => l.hash.toLowerCase() === leafHash.toLowerCase(),
      ) ?? -1;
    const offendingHash = leafIndex >= 0 ? leafHash : undefined;

    if (rejectedBatch) {
      rejectedBatch.status = "rejected";
      rejectedBatch.violationCode = violationCode;
      rejectedBatch.violatingLeafHash = offendingHash;
    }

    // Mark every later pending batch rejected and hold honest leaves
    const sorted = Object.values(store.state.batches).sort((a, b) =>
      a.batchNo < b.batchNo ? -1 : 1,
    );
    for (const b of sorted) {
      if (b.batchNo >= batchNo && b.status === "pending") {
        b.status = "rejected";
      }
      if (b.batchNo >= batchNo && b.status === "rejected") {
        for (let i = 0; i < b.leaves.length; i++) {
          const leaf = b.leaves[i]!;
          if (b.batchNo === batchNo && i === leafIndex) continue;
          const alreadyHeld = store.state.held.some(
            (h) => h.leaf.hash.toLowerCase() === leaf.hash.toLowerCase(),
          );
          if (!alreadyHeld) {
            store.state.held.push({
              leaf,
              agentKey:
                b.agentKeys[leaf.mandateId.toLowerCase()] ?? ("0x" as Hex),
              queuedAt: Date.now(),
            });
          }
        }
      }
    }

    // Roll per-mandate tips back to last leaf in a non-rejected batch
    store.state.tips = { ...store.state.confirmedTips };

    if (!isCatchup) {
      log.breach(
        `batch #${batchNo} rejected (${violationCode}${offendingHash ? ` at leaf ${offendingHash.slice(0, 10)}…` : ""}) · batching paused`,
      );
    }
  }
}

/**
 * KageSettlement resets its head after a rejection, so a batch number can be used
 * again. Keep the old (rejected) record under a suffixed key as evidence and free
 * the plain key for the new batch.
 */
export function archiveReplacedBatch(
  store: OperatorStore,
  key: string,
  newHeaderHash: Hex,
): void {
  const existing = store.state.batches[key];
  if (!existing) return;
  if (existing.headerHash.toLowerCase() === newHeaderHash.toLowerCase()) return;
  store.state.batches[`${key}~${existing.headerHash.slice(2, 10)}`] = existing;
  delete store.state.batches[key];
}
