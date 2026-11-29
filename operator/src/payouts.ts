import { buildTree } from "@kage/sdk";
import type { OperatorChain } from "./chain.js";
import type { OperatorConfig } from "./config.js";
import { formatHashLink, shortHash, type Logger } from "./log.js";
import { writeReceiptsForBatch } from "./receipts.js";
import type { OperatorStore } from "./store.js";

export async function processFinalizedBatch(
  batchNo: bigint,
  store: OperatorStore,
  chain: OperatorChain,
  config: OperatorConfig,
  log: Logger,
): Promise<void> {
  const key = batchNo.toString(10);
  const batch = store.state.batches[key];
  if (!batch) return;
  if (batch.leaves.length === 0) return;

  const tree = buildTree(batch.leaves.map((l) => l.hash));

  for (let i = 0; i < batch.leaves.length; i++) {
    const leaf = batch.leaves[i]!;
    const alreadyPaid = await chain.client.isLeafPaid(leaf.hash);
    if (alreadyPaid) continue;

    const tx = await chain.client.withdraw(
      batchNo,
      i,
      leaf,
      tree.proof(i),
    );
    const receipt = await tx.wait();
    batch.withdrawalTxs.push(receipt.transactionHash);
    store.state.confirmedTips[leaf.mandateId.toLowerCase()] = leaf;
    store.state.lastPaidLeaf = {
      leaf,
      agentKey:
        batch.agentKeys[leaf.mandateId.toLowerCase()] ?? ("0x" as `0x${string}`),
    };
    await store.save();

    log.ok(
      `paid ${shortHash(leaf.hash)} → ${shortHash(leaf.recipient)} (${leaf.amount.toString()}) · ${formatHashLink(receipt.transactionHash)}`,
    );
  }

  if (!batch.receiptWritten) {
    await writeReceiptsForBatch(batch, store, config, log);
  }
}
