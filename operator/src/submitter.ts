import {
  ensureEvmWindow,
  signBatch,
  type KeyBundle,
  type SignedBatch,
} from "@kage/sdk";
import type { BuiltBatchCandidate } from "./batcher.js";
import type { OperatorChain } from "./chain.js";
import { archiveReplacedBatch } from "./chain.js";
import type { OperatorConfig } from "./config.js";
import { formatHashLink, type Logger } from "./log.js";
import type { OperatorStore } from "./store.js";

const RETRY_DELAYS_MS = [2000, 5000, 10_000];

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function isHeadMismatchError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes("WrongBatchNo") || msg.includes("WrongPrevHeader");
}

function isWindowError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.toLowerCase().includes("window");
}

function isRetryableNetworkError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes("nonce too low") ||
    msg.includes("timeout") ||
    msg.includes("network") ||
    msg.includes("econn") ||
    msg.includes("fetch failed")
  );
}

export class Submitter {
  private windowChecked = false;
  inFlight = false;

  async submit(opts: {
    candidate: BuiltBatchCandidate;
    keys: KeyBundle;
    chain: OperatorChain;
    store: OperatorStore;
    config: OperatorConfig;
    log: Logger;
  }): Promise<boolean> {
    const { candidate, keys, chain, store, config, log } = opts;
    this.inFlight = true;

    try {
      if (config.pqMode === "real" && !this.windowChecked) {
        await ensureEvmWindow({
          address: chain.operatorAddress,
          restUrl: config.restUrl,
        });
        this.windowChecked = true;
      }

      const { bond, minBond } = await chain.client.getOperatorBond(
        chain.operatorAddress,
      );
      if (bond < minBond) {
        log.error(
          `bond too small (${Number(bond) / 1e18} QOR < ${Number(minBond) / 1e18} QOR). Fix: bondOperator(${Number(minBond) / 1e18}e18) via kage/contracts`,
        );
        // Re-insert leaves at the front of the queue
        const restored = candidate.leaves.map((leaf) => ({
          leaf,
          agentKey:
            candidate.agentKeys[leaf.mandateId.toLowerCase()] ??
            ("0x" as `0x${string}`),
          queuedAt: Date.now(),
        }));
        store.state.queue = [...restored, ...store.state.queue];
        await store.save();
        return false;
      }

      const signedBatch: SignedBatch = await signBatch(
        candidate.header,
        candidate.leaves,
        keys.dsa.secretKey,
        { chainId: config.chainId, settlementAddress: config.settlementAddress },
      );

      let lastErr: unknown;
      for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
        try {
          const tx = await chain.client.submitBatch(signedBatch, {
            operatorKey: keys.dsa.publicKey,
            ciphertext: candidate.ciphertext,
          });
          const receipt = await tx.wait();

          let windowEndsAt = candidate.header.submittedAt + 600n;
          try {
            const onChainBatch = await chain.client.getBatch(candidate.batchNo);
            windowEndsAt = onChainBatch.challengeDeadline;
          } catch {
            // fallback to 600s
          }

          // The event poller may have seen this batch (and even its rejection: a
          // watchtower can challenge in the next block) while we waited for the
          // receipt. Keep what it recorded instead of resetting it to pending.
          const key = candidate.batchNo.toString(10);
          const seen = store.state.batches[key];
          const sameBatch =
            seen && seen.headerHash.toLowerCase() === signedBatch.headerHash.toLowerCase()
              ? seen
              : undefined;
          if (sameBatch?.status !== "rejected") {
            store.state.head = {
              batchNo: candidate.batchNo,
              headerHash: signedBatch.headerHash,
            };
          }
          archiveReplacedBatch(store, key, signedBatch.headerHash);
          store.state.batches[key] = {
            ...sameBatch,
            batchNo: candidate.batchNo,
            header: candidate.header,
            headerHash: signedBatch.headerHash,
            operatorSig: `0x${Buffer.from(signedBatch.operatorSig.bytes).toString("hex")}`,
            leaves: candidate.leaves,
            agentKeys: candidate.agentKeys,
            ciphertextHash: candidate.header.ciphertextHash,
            status: sameBatch?.status ?? "pending",
            windowEndsAt,
            submitTxHash: receipt.transactionHash,
            withdrawalTxs: sameBatch?.withdrawalTxs ?? [],
            receiptWritten: sameBatch?.receiptWritten ?? false,
          };
          await store.save();

          const endStr = new Date(Number(windowEndsAt) * 1000)
            .toTimeString()
            .slice(0, 8);
          log.ok(
            `batch #${candidate.batchNo} submitted · ${candidate.leaves.length} ${candidate.leaves.length === 1 ? "leaf" : "leaves"} · window ends ${endStr} · ${formatHashLink(receipt.transactionHash)}`,
          );
          return true;
        } catch (err) {
          lastErr = err;
          if (isHeadMismatchError(err)) {
            const head = await chain.client.getHead();
            store.state.head = head;
            const restored = candidate.leaves.map((leaf) => ({
              leaf,
              agentKey:
                candidate.agentKeys[leaf.mandateId.toLowerCase()] ??
                ("0x" as `0x${string}`),
              queuedAt: Date.now(),
            }));
            store.state.queue = [...restored, ...store.state.queue];
            await store.save();
            log.error(
              `Batch head mismatch; re-synced head to #${head.batchNo} and re-queued leaves`,
            );
            return false;
          }

          if (config.pqMode === "real" && isWindowError(err)) {
            await ensureEvmWindow({
              address: chain.operatorAddress,
              restUrl: config.restUrl,
            });
          }

          if (
            attempt < RETRY_DELAYS_MS.length &&
            (isRetryableNetworkError(err) || isWindowError(err))
          ) {
            await sleep(RETRY_DELAYS_MS[attempt]!);
            continue;
          }
          throw err;
        }
      }

      throw lastErr;
    } finally {
      this.inFlight = false;
    }
  }
}
