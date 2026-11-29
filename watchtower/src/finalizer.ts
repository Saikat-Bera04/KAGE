import type { KageClient } from "@kage/sdk";
import { formatHashLink, type Logger } from "./log.js";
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

export async function runFinalizerPass(opts: {
  client: KageClient;
  store: WatchtowerStore;
  log: Logger;
  nowSeconds?: bigint;
}): Promise<bigint[]> {
  const { client, store, log } = opts;
  const nowSec = opts.nowSeconds ?? BigInt(Math.floor(Date.now() / 1000));
  const finalized: bigint[] = [];

  const ordered: WatchedBatch[] = Object.values(store.state.batches).sort(
    (a, b) => (a.batchNo < b.batchNo ? -1 : 1),
  );

  for (const batch of ordered) {
    if (batch.status === "final" || batch.status === "rejected") {
      continue;
    }

    // Must finalize strictly in order: stop at the first pending batch whose window hasn't elapsed
    if (nowSec < batch.windowEndsAt) {
      break;
    }

    const onChain = await client.getBatch(batch.batchNo);
    if (onChain.finalized) {
      batch.status = "final";
      await store.save();
      continue;
    }
    if (onChain.challenged) {
      batch.status = "rejected";
      await store.save();
      continue;
    }

    let baseGasPrice: bigint;
    try {
      baseGasPrice = await client.publicClient.getGasPrice();
    } catch {
      baseGasPrice = 1_000_000_000n;
    }

    let gasPrice = (baseGasPrice * 120n) / 100n;
    let done = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const tx = await client.finalize(batch.batchNo, { gasPrice });
        const receipt = await Promise.race([
          tx.wait(),
          sleep(20_000).then(() => {
            throw new Error("timeout waiting for finalize confirmation");
          }),
        ]);
        batch.status = "final";
        batch.finalizeTxHash = receipt.transactionHash;
        store.pushAlert({
          kind: "finalized",
          batchNo: Number(batch.batchNo),
          txHash: receipt.transactionHash,
          text: `Batch #${batch.batchNo} finalized cleanly after challenge window.`,
        });
        await store.save();
        log.ok(
          `batch #${batch.batchNo} final · ${formatHashLink(receipt.transactionHash)}`,
        );
        finalized.push(batch.batchNo);
        done = true;
        break;
      } catch (err) {
        if (attempt < 2 && isReplacementOrTimeout(err)) {
          gasPrice = (gasPrice * 120n) / 100n;
          continue;
        }
        log.error(
          `Finalize failed for batch #${batch.batchNo}: ${err instanceof Error ? err.message : String(err)}`,
        );
        break;
      }
    }

    if (!done) {
      break;
    }
  }

  return finalized;
}
