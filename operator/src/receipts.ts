import { existsSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  buildReceipt,
  parseBytesField,
  serializeJson,
  ZERO_BYTES32,
  type Hex,
  type SignedBatch,
} from "@kage/sdk";
import type { OperatorConfig } from "./config.js";
import type { Logger } from "./log.js";
import type { OperatorStore, StoredBatch } from "./store.js";

export async function writeReceiptsForBatch(
  batch: StoredBatch,
  store: OperatorStore,
  config: OperatorConfig,
  log: Logger,
): Promise<string[]> {
  if (batch.leaves.length === 0) return [];

  await mkdir(config.receiptsDir, { recursive: true });

  const signedBatch: SignedBatch = {
    header: batch.header,
    headerHash: batch.headerHash,
    operatorSig: {
      alg: "ML-DSA-87",
      bytes:
        batch.operatorSig && batch.operatorSig !== "0x"
          ? parseBytesField(batch.operatorSig)
          : new Uint8Array(4627),
    },
    leaves: batch.leaves,
  };

  const taskRefs = Array.from(
    new Set(batch.leaves.map((l) => l.taskRef.toLowerCase() as Hex)),
  );
  const writtenPaths: string[] = [];

  for (const taskRef of taskRefs) {
    const firstLeaf = batch.leaves.find(
      (l) => l.taskRef.toLowerCase() === taskRef,
    );
    const mandateId = firstLeaf?.mandateId ?? ZERO_BYTES32;
    const mandateTx =
      store.state.mandateTxHashes[mandateId.toLowerCase()] ?? ZERO_BYTES32;

    const receipt = buildReceipt(taskRef, signedBatch, {
      mandateId,
      mandate: mandateTx,
      batch: batch.submitTxHash,
      finalize: batch.finalizeTxHash,
      withdrawals: batch.withdrawalTxs,
    });

    const outPath = resolve(config.receiptsDir, `${taskRef}.json`);
    const tmpPath = `${outPath}.tmp`;
    await writeFile(tmpPath, serializeJson(receipt, 2) + "\n", "utf8");
    await rename(tmpPath, outPath);
    writtenPaths.push(outPath);

    log.ok(`receipt written · run: kage verify receipts/${taskRef}.json`);
  }

  batch.receiptWritten = true;
  await store.save();
  return writtenPaths;
}

export function getReceiptPath(
  receiptsDir: string,
  taskRef: string,
): string | null {
  const clean = taskRef.toLowerCase();
  const p = resolve(receiptsDir, `${clean}.json`);
  return existsSync(p) ? p : null;
}
