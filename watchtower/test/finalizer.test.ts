import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keccak256, toBytes } from "viem";
import { afterEach, describe, expect, it } from "vitest";
import { ZERO_BYTES32, type KageClient } from "@kage/sdk";
import { runFinalizerPass } from "../src/finalizer.js";
import { createLogger } from "../src/log.js";
import { WatchtowerStore } from "../src/store.js";

describe("watchtower finalizer & atomic store", () => {
  let tmpDir = "";

  afterEach(() => {
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
  });

  it("never finalizes out of order", async () => {
    tmpDir = mkdtempSync(join(tmpdir(), "kage-wt-fin-"));
    const store = new WatchtowerStore(tmpDir);
    const txHash = keccak256(toBytes("fin-tx"));

    // Batch 1 ends at t=2000; Batch 2 ends at t=1500
    store.state.batches["1"] = {
      batchNo: 1n,
      header: {
        batchNo: 1n,
        prevHeaderHash: ZERO_BYTES32,
        actionRoot: ZERO_BYTES32,
        leafCount: 1,
        ciphertextHash: ZERO_BYTES32,
        submittedAt: 1000n,
      },
      headerHash: ZERO_BYTES32,
      operator: "0x4444444444444444444444444444444444444444",
      status: "pending",
      windowEndsAt: 2000n,
      submitTxHash: ZERO_BYTES32,
      member: true,
      inspected: true,
      leaves: [],
      agentKeys: {},
    };
    store.state.batches["2"] = {
      ...store.state.batches["1"]!,
      batchNo: 2n,
      windowEndsAt: 1500n,
    };

    const finalizedCalls: bigint[] = [];
    const client = {
      publicClient: {
        async getGasPrice() {
          return 1_000_000_000n;
        },
      },
      async getBatch(no: bigint) {
        return { batchNo: no, challenged: false, finalized: false };
      },
      async finalize(no: bigint) {
        finalizedCalls.push(no);
        return {
          hash: txHash,
          async wait() {
            return {
              transactionHash: txHash,
              blockNumber: 10n,
              status: "success" as const,
            };
          },
        };
      },
    } as unknown as KageClient;

    // At t=1600: batch 1 window hasn't passed, so batch 2 must NOT finalize either
    const pass1 = await runFinalizerPass({
      client,
      store,
      log: createLogger("watchtower", "json"),
      nowSeconds: 1600n,
    });
    expect(pass1).toEqual([]);
    expect(finalizedCalls).toEqual([]);

    // At t=2100: both finalize in order [1n, 2n]
    const pass2 = await runFinalizerPass({
      client,
      store,
      log: createLogger("watchtower", "json"),
      nowSeconds: 2100n,
    });
    expect(pass2).toEqual([1n, 2n]);
    expect(finalizedCalls).toEqual([1n, 2n]);
  });

  it("watchtower store survives a crash mid-write (temp file + rename)", async () => {
    tmpDir = mkdtempSync(join(tmpdir(), "kage-wt-store-"));
    const store = new WatchtowerStore(tmpDir);
    store.state.lastSyncedBlock = 42n;
    await store.save();

    writeFileSync(`${store.filePath}.tmp`, "{broken", "utf8");
    const parsed = JSON.parse(readFileSync(store.filePath, "utf8"));
    expect(parsed.lastSyncedBlock).toBe("42");

    const reloaded = new WatchtowerStore(tmpDir);
    await reloaded.load();
    expect(reloaded.state.lastSyncedBlock).toBe(42n);
  });
});
