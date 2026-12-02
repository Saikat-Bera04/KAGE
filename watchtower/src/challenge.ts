import {
  VIOLATION_LABELS,
  type ChallengeArgs,
  type Hex,
  type KageClient,
  type Violation,
} from "@kage/sdk";
import { formatHashLink, shortHash, type Logger } from "./log.js";
import type { WatchedBatch, WatchtowerStore } from "./store.js";

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function isReplacementOrTimeout(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes("replacement underpriced") ||
    msg.includes("underpriced") ||
    msg.includes("timeout")
  );
}

export async function submitChallenge(opts: {
  batch: WatchedBatch;
  violations: Violation[];
  challenges: ChallengeArgs[];
  client: KageClient;
  store: WatchtowerStore;
  log: Logger;
}): Promise<boolean> {
  const { batch, violations, challenges, client, store, log } = opts;

  for (let i = 0; i < challenges.length; i++) {
    const args = challenges[i]!;
    const violation = violations[i]!;

    // Stop if batch is no longer pending
    const onChain = await client.getBatch(batch.batchNo);
    if (onChain.challenged || onChain.finalized) {
      batch.status = onChain.challenged ? "rejected" : "final";
      await store.save();
      return false;
    }

    // Dry run first via eth_call
    const dry = await client.dryRunChallenge(args);
    if (!dry.ok) {
      log.error(
        `SDK/contract mismatch on batch #${batch.batchNo} ${violation.code}: ${dry.errorName ?? "ChallengeFailed"} (${dry.reason ?? "reverted"})`,
      );
      continue;
    }

    let baseGasPrice: bigint;
    try {
      baseGasPrice = await client.publicClient.getGasPrice();
    } catch {
      baseGasPrice = 1_000_000_000n;
    }

    let gasPrice = (baseGasPrice * 120n) / 100n;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const latest = await client.getBatch(batch.batchNo);
        if (latest.challenged || latest.finalized) {
          batch.status = latest.challenged ? "rejected" : "final";
          await store.save();
          return false;
        }

        const tx = await client.challengeViolation(args, { gasPrice });
        const receipt = await Promise.race([
          tx.wait(),
          sleep(20_000).then(() => {
            throw new Error("timeout waiting for challenge confirmation");
          }),
        ]);

        batch.status = "rejected";
        batch.challengeTxHash = receipt.transactionHash;

        const leaf = args.leaf;
        const reasonLine =
          violation.code === "V2"
            ? `V2 · recipient ${shortHash(leaf.recipient)} is not approved by mandate ${shortHash(leaf.mandateId)}`
            : `${violation.code} · ${VIOLATION_LABELS[violation.code]} (mandate ${shortHash(leaf.mandateId)})`;

        log.block([
          `breach in batch #${batch.batchNo}`,
          reasonLine,
          `challenge sent  ${formatHashLink(receipt.transactionHash)}  → confirmed in block ${receipt.blockNumber.toString()}`,
          `batch #${batch.batchNo} rejected · operator slashed 20 QOR · 10 to watchtower, 10 to the user`,
        ]);

        store.pushAlert({
          kind: "breach-proven",
          batchNo: Number(batch.batchNo),
          violation: violation.code,
          txHash: receipt.transactionHash,
          text: `Mandate breach proven (${violation.code} · ${VIOLATION_LABELS[violation.code]}). Batch #${batch.batchNo} rejected.`,
        });
        await store.save();
        return true;
      } catch (err) {
        if (attempt < 2 && isReplacementOrTimeout(err)) {
          gasPrice = (gasPrice * 120n) / 100n;
          continue;
        }
        log.error(
          `Challenge tx failed on batch #${batch.batchNo}: ${err instanceof Error ? err.message : String(err)}`,
        );
        break;
      }
    }
  }

  const first = violations[0];
  if (first) {
    store.pushAlert({
      kind: "breach-unprovable",
      batchNo: Number(batch.batchNo),
      violation: first.code,
      txHash: batch.submitTxHash,
      text: `Batch #${batch.batchNo} breaks ${first.code} (${VIOLATION_LABELS[first.code]}) but the contract accepts no challenge for it. Payout is still guarded on chain (paidLeaf, caps).`,
    });
    await store.save();
  }
  return false;
}

export type { Hex };
