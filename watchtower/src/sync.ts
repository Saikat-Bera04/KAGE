import {
  parseBytesField,
  toHexBytes,
  type Hex,
  type KageClient,
  type KemSecretKey,
  type SettlementEvent,
} from "@kage/sdk";
import { submitChallenge } from "./challenge.js";
import { decryptBatchPayload } from "./decrypt.js";
import { inspectWatchedBatch } from "./inspect.js";
import { formatHashLink, type Logger } from "./log.js";
import type { WatchedBatch, WatchtowerStore } from "./store.js";

export async function syncWatchtower(opts: {
  client: KageClient;
  store: WatchtowerStore;
  kemSecretKey: KemSecretKey;
  deployBlock: bigint;
  log: Logger;
  isCatchup?: boolean;
}): Promise<void> {
  const { client, store, kemSecretKey, deployBlock, log, isCatchup } = opts;

  const fromBlock =
    store.state.lastSyncedBlock > 10n
      ? store.state.lastSyncedBlock - 10n
      : deployBlock;

  const events = await client.scanEvents({
    fromBlock,
    chunkSize: 2000n,
  });

  await applyWatchtowerEvents({
    events,
    client,
    store,
    kemSecretKey,
    log,
    isCatchup,
  });
}

export async function applyWatchtowerEvents(opts: {
  events: SettlementEvent[];
  client: KageClient;
  store: WatchtowerStore;
  kemSecretKey: KemSecretKey;
  log: Logger;
  isCatchup?: boolean;
}): Promise<void> {
  const { events, client, store, kemSecretKey, log, isCatchup } = opts;
  const ciphertextByBatch = new Map<string, Uint8Array>();

  for (const ev of events) {
    if (ev.eventName === "CiphertextPosted") {
      ciphertextByBatch.set(
        ev.batchNo.toString(10),
        parseBytesField(ev.ciphertext),
      );
    }
  }

  for (const ev of events) {
    const evKey = `${ev.txHash}:${ev.logIndex}`;
    if (store.state.seenEvents[evKey]) continue;
    store.state.seenEvents[evKey] = true;

    if (ev.blockNumber > store.state.lastSyncedBlock) {
      store.state.lastSyncedBlock = ev.blockNumber;
    }

    if (ev.eventName === "MandateRegistered") {
      const m = await client.getMandate(ev.mandateId);
      if (m && m.userKey !== "0x") {
        store.state.mandates[ev.mandateId.toLowerCase()] = m;
      }
    } else if (ev.eventName === "MandateRevoked") {
      const mKey = ev.mandateId.toLowerCase();
      delete store.state.mandates[mKey];
      store.state.revokedAtByMandate[mKey] = ev.revokedAt;
    } else if (ev.eventName === "BatchSubmitted") {
      const key = ev.batchNo.toString(10);
      // KageSettlement reuses a batch number after a rejection resets the head:
      // keep the rejected record as evidence under a suffixed key.
      const previous = store.state.batches[key];
      if (
        previous &&
        previous.headerHash.toLowerCase() !== ev.headerHash.toLowerCase()
      ) {
        store.state.batches[`${key}~${previous.headerHash.slice(2, 10)}`] = previous;
        delete store.state.batches[key];
      }
      if (!store.state.batches[key]) {
        const onChain = await client.getBatch(ev.batchNo);
        const batch: WatchedBatch = {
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
          operator: onChain.operator,
          status: onChain.challenged
            ? "rejected"
            : onChain.finalized
              ? "final"
              : "pending",
          windowEndsAt: onChain.challengeDeadline,
          submitTxHash: ev.txHash,
          member: false,
          inspected: false,
          leaves: [],
          agentKeys: {},
        };
        store.state.batches[key] = batch;

        store.pushAlert({
          kind: "batch-submitted",
          batchNo: Number(ev.batchNo),
          txHash: ev.txHash,
          text: `Batch #${ev.batchNo} submitted (${onChain.leafCount} ${onChain.leafCount === 1 ? "leaf" : "leaves"}).`,
        });

        const ctBytes =
          ciphertextByBatch.get(key) ??
          (await client.getBatchCiphertext(ev.batchNo, {
            fromBlock: ev.blockNumber,
            toBlock: ev.blockNumber,
          }));

        if (!ctBytes) {
          log.info(`batch #${ev.batchNo}: no ciphertext found on chain`);
          await store.save();
          continue;
        }

        const decrypted = await decryptBatchPayload({
          batchNo: ev.batchNo,
          prevHeaderHash: onChain.prevHeaderHash,
          expectedCiphertextHash: onChain.ciphertextHash,
          ciphertextBytes: ctBytes,
          kemSecretKey,
        });

        if (!decrypted.ok) {
          if (decrypted.reason === "not-member") {
            batch.member = false;
            batch.inspected = true;
            log.info(`batch #${ev.batchNo}: not a member, cannot inspect`);
          } else {
            batch.invalidPayload = true;
            batch.inspected = true;
            log.breach(
              `batch #${ev.batchNo} payload is invalid: ${decrypted.detail}`,
            );
            store.pushAlert({
              kind: "invalid-payload",
              batchNo: Number(ev.batchNo),
              txHash: ev.txHash,
              text: `Batch #${ev.batchNo} payload is invalid: ${decrypted.detail}`,
            });
          }
          await store.save();
          continue;
        }

        batch.member = true;
        batch.leaves = decrypted.leaves;
        for (const [mId, pk] of Object.entries(decrypted.agentKeys)) {
          batch.agentKeys[mId] = toHexBytes(pk.bytes);
        }

        const outcome = await inspectWatchedBatch(batch, client, store, log);
        if (outcome.kind === "invalid-payload") {
          batch.invalidPayload = true;
          log.breach(
            `batch #${ev.batchNo} payload is invalid: ${outcome.detail}`,
          );
          store.pushAlert({
            kind: "invalid-payload",
            batchNo: Number(ev.batchNo),
            txHash: ev.txHash,
            text: `Batch #${ev.batchNo} payload is invalid: ${outcome.detail}`,
          });
        } else if (outcome.kind === "clean") {
          log.ok(
            `batch #${ev.batchNo} verified clean (${batch.leaves.length} ${batch.leaves.length === 1 ? "leaf" : "leaves"}) · ${formatHashLink(ev.txHash)}`,
          );
        } else if (
          outcome.kind === "violations" &&
          batch.status === "pending" &&
          !isCatchup
        ) {
          await submitChallenge({
            batch,
            violations: outcome.violations,
            challenges: outcome.challenges,
            client,
            store,
            log,
          });
        }
      }
    } else if (ev.eventName === "BatchRejected") {
      const batch = store.state.batches[ev.batchNo.toString(10)];
      if (batch) {
        batch.status = "rejected";
      }
    } else if (ev.eventName === "OperatorSlashed") {
      store.pushAlert({
        kind: "slashed",
        batchNo: Number(ev.batchNo),
        txHash: ev.txHash,
        text: `Operator slashed ${Number(ev.amount) / 1e18} QOR for Batch #${ev.batchNo}.`,
      });
    } else if (ev.eventName === "BatchFinalized") {
      const batch = store.state.batches[ev.batchNo.toString(10)];
      if (batch && batch.status !== "final") {
        batch.status = "final";
        batch.finalizeTxHash = ev.txHash;
      }
    } else if (ev.eventName === "Withdrawn") {
      store.pushAlert({
        kind: "withdrawn",
        batchNo: Number(ev.batchNo),
        txHash: ev.txHash,
        text: `Withdrawal paid for Batch #${ev.batchNo}.`,
      });
    }

    await store.save();
  }
}

export type { Hex };
