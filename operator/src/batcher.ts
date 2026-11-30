import {
  buildBatch,
  checkBatch,
  type Hex,
  type Mandate,
  type SignedLeaf,
} from "@kage/sdk";
import type { OperatorChain } from "./chain.js";
import type { OperatorConfig } from "./config.js";
import type { Logger } from "./log.js";
import { sealBatchPayload, type KemKeyResolver } from "./sealer.js";
import type { OperatorStore, QueuedLeaf } from "./store.js";

export function shouldCutBatch(
  queueLength: number,
  lastCutAt: number,
  now: number,
  config: Pick<OperatorConfig, "batchMaxLeaves" | "batchIntervalMs">,
): boolean {
  if (queueLength === 0) return false;
  if (queueLength >= config.batchMaxLeaves) return true;
  return now - lastCutAt >= config.batchIntervalMs;
}

export interface BuiltBatchCandidate {
  batchNo: bigint;
  prevHeaderHash: Hex;
  header: ReturnType<typeof buildBatch>;
  leaves: SignedLeaf[];
  agentKeys: Record<string, Hex>;
  ciphertext: Uint8Array;
  evilModeUsed: boolean;
}

export async function cutBatchCandidate(opts: {
  store: OperatorStore;
  chain: OperatorChain;
  config: OperatorConfig;
  operatorAddress: AddressLike;
  resolveKem: KemKeyResolver;
  log: Logger;
}): Promise<BuiltBatchCandidate | null> {
  const { store, chain, config, log } = opts;
  if (store.state.queue.length === 0) return null;

  const evilActive = store.state.evilNextBatch !== null;
  let selected: QueuedLeaf[] = store.state.queue.slice(
    0,
    config.batchMaxLeaves,
  );
  if (selected.length === 0) return null;

  // The contract requires block.timestamp - 300 <= submittedAt <= block.timestamp,
  // so stamp the header from chain time rather than the local clock.
  let chainNow: bigint;
  try {
    chainNow = await chain.client.getChainTime();
  } catch {
    chainNow = BigInt(Math.floor(Date.now() / 1000));
  }
  const submittedAt = chainNow - 2n;
  const batchNo = store.state.head.batchNo + 1n;
  const prevHeaderHash = store.state.head.headerHash;

  if (!evilActive) {
    // Re-run checkBatch on the candidate set before sealing/submitting
    let clean = false;
    while (!clean && selected.length > 0) {
      const mandates = new Map<Hex, Mandate>();
      const lastLeafByMandate = new Map<Hex, SignedLeaf>();
      const revokedAtByMandate = new Map<Hex, bigint>();

      for (const q of selected) {
        const mKey = q.leaf.mandateId.toLowerCase() as Hex;
        const cached = await chain.getMandateCached(q.leaf.mandateId);
        if (cached) {
          mandates.set(q.leaf.mandateId, cached.sdk);
          if (cached.onChain.revokedAt > 0n) {
            revokedAtByMandate.set(q.leaf.mandateId, cached.onChain.revokedAt);
          }
        }
        const confirmed = store.state.confirmedTips[mKey];
        if (confirmed) {
          lastLeafByMandate.set(q.leaf.mandateId, confirmed);
        }
      }

      const leaves = selected.map((q) => q.leaf);
      const tempHeader = buildBatch({
        batchNo,
        prevHeaderHash,
        leaves,
        ciphertextHash:
          "0x0000000000000000000000000000000000000000000000000000000000000001",
        submittedAt,
      });

      const violations = checkBatch(
        {
          header: tempHeader,
          headerHash: prevHeaderHash,
          operatorSig: { alg: "ML-DSA-87", bytes: new Uint8Array(4627) },
          leaves,
        },
        mandates,
        {
          lastLeafByMandate,
          revokedAtByMandate,
          domain: {
            chainId: config.chainId,
            settlementAddress: config.settlementAddress,
          },
        },
      );

      if (violations.length === 0) {
        clean = true;
      } else {
        const first = violations[0]!;
        const bad = selected[first.leafIndex]!;
        log.error(
          `Batcher dropped leaf ${bad.leaf.hash.slice(0, 10)}… (${first.code}: ${first.reason})`,
        );
        store.state.rejectedAtIntake.push({
          leaf: bad.leaf,
          agentKey: bad.agentKey,
          reason: `${first.code}: ${first.reason}`,
          at: Date.now(),
        });
        selected = selected.filter((_, idx) => idx !== first.leafIndex);
        store.state.queue = store.state.queue.filter(
          (q) => q.leaf.hash.toLowerCase() !== bad.leaf.hash.toLowerCase(),
        );
        await store.save();
      }
    }
  }

  if (selected.length === 0) {
    return null;
  }

  const leaves = selected.map((q) => q.leaf);
  const agentKeys: Record<string, Hex> = {};
  for (const q of selected) {
    agentKeys[q.leaf.mandateId.toLowerCase()] = q.agentKey;
  }

  const sealed = await sealBatchPayload({
    batchNo,
    prevHeaderHash,
    leaves,
    agentKeys,
    chain,
    config,
    operatorAddress: opts.operatorAddress,
    resolveKem: opts.resolveKem,
    log,
  });

  const header = buildBatch({
    batchNo,
    prevHeaderHash,
    leaves,
    ciphertextHash: sealed.ciphertextHash,
    submittedAt,
  });

  // Remove selected leaves from queue and consume one-shot evil flag
  const selectedHashes = new Set(leaves.map((l) => l.hash.toLowerCase()));
  store.state.queue = store.state.queue.filter(
    (q) => !selectedHashes.has(q.leaf.hash.toLowerCase()),
  );
  store.state.evilNextBatch = null;
  await store.save();

  return {
    batchNo,
    prevHeaderHash,
    header,
    leaves,
    agentKeys,
    ciphertext: sealed.envelope.bytes,
    evilModeUsed: evilActive,
  };
}

type AddressLike = `0x${string}`;
