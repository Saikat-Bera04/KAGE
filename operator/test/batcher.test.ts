import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cutBatchCandidate, shouldCutBatch } from "../src/batcher.js";
import type { OperatorChain } from "../src/chain.js";
import type { OperatorConfig } from "../src/config.js";
import { createLogger } from "../src/log.js";
import { OperatorStore } from "../src/store.js";

describe("operator batcher & atomic store", () => {
  let tmpDir = "";

  afterEach(() => {
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
  });

  it("cuts on size and on time, and never builds an empty batch", async () => {
    const cfg = { batchMaxLeaves: 4, batchIntervalMs: 15_000 };
    expect(shouldCutBatch(0, 0, 100_000, cfg)).toBe(false);
    expect(shouldCutBatch(4, 99_000, 100_000, cfg)).toBe(true);
    expect(shouldCutBatch(2, 90_000, 100_000, cfg)).toBe(false);
    expect(shouldCutBatch(2, 80_000, 100_000, cfg)).toBe(true);

    tmpDir = mkdtempSync(join(tmpdir(), "kage-op-batcher-"));
    const store = new OperatorStore(tmpDir);
    const candidate = await cutBatchCandidate({
      store,
      chain: {} as OperatorChain,
      config: { ...cfg, maxPayloadBytes: 24_000 } as OperatorConfig,
      operatorAddress: "0x1111111111111111111111111111111111111111",
      resolveKem: async () => null,
      log: createLogger("operator", "json"),
    });
    expect(candidate).toBeNull();
  });

  it("store survives a simulated crash mid-write (orphan .tmp leaves state.json intact)", async () => {
    tmpDir = mkdtempSync(join(tmpdir(), "kage-op-store-"));
    const store = new OperatorStore(tmpDir);
    store.state.stopped = true;
    await store.save();

    // Simulate a crash leaving a corrupted .tmp file
    writeFileSync(`${store.filePath}.tmp`, "{corrupt-partial-write", "utf8");
    const raw = readFileSync(store.filePath, "utf8");
    expect(JSON.parse(raw).stopped).toBe(true);

    const reloaded = new OperatorStore(tmpDir);
    await reloaded.load();
    expect(reloaded.state.stopped).toBe(true);
  });
});
