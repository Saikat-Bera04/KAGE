import pc from "picocolors";
import {
  runDoctorChecks,
  SDK_VERSION,
  setPqMode,
  type KemPublicKey,
} from "@kage/sdk";
import { loadKeyFile } from "@kage/sdk/node";
import { cutBatchCandidate, shouldCutBatch } from "./batcher.js";
import { OperatorChain } from "./chain.js";
import {
  formatConfigSummary,
  loadOperatorConfig,
  type OperatorConfig,
} from "./config.js";
import { createLogger, type Logger } from "./log.js";
import { processFinalizedBatch } from "./payouts.js";
import { createDefaultKemResolver, type KemKeyResolver } from "./sealer.js";
import { createOperatorServer } from "./server.js";
import { OperatorStore } from "./store.js";
import { Submitter } from "./submitter.js";

export interface RunningOperator {
  config: OperatorConfig;
  store: OperatorStore;
  chain: OperatorChain;
  log: Logger;
  port: number;
  tickBatcher(): Promise<void>;
  pollEvents(): Promise<void>;
  stop(): Promise<void>;
}

export async function startOperator(opts: {
  config?: OperatorConfig;
  skipDoctor?: boolean;
  extraKemKeys?: Map<string, KemPublicKey>;
  resolveKem?: KemKeyResolver;
} = {}): Promise<RunningOperator> {
  const config = opts.config ?? loadOperatorConfig();
  setPqMode(config.pqMode);
  const log = createLogger("operator", config.logFormat);

  if (config.logFormat === "pretty") {
    const glyph =
      process.stdout.isTTY && !process.env.NO_COLOR
        ? `\x1b[38;2;155;140;255m◐\x1b[0m`
        : "◐";
    process.stdout.write(
      `${glyph} kage operator ${pc.dim(SDK_VERSION)}\n`,
    );
    for (const [k, v] of formatConfigSummary(config)) {
      process.stdout.write(`  ${pc.dim(k.padEnd(12, " "))} ${v}\n`);
    }
  }

  const keys = await loadKeyFile(config.keysFile);
  const chain = new OperatorChain(config);

  if (!opts.skipDoctor) {
    const checks = await runDoctorChecks({
      rpcUrl: config.rpcUrl,
      restUrl: config.restUrl,
      chainId: config.chainId,
      settlementAddress: config.settlementAddress,
      accountAddress: chain.operatorAddress,
      pqMode: config.pqMode,
    });
    const failed = checks.filter((c) => !c.ok);
    if (failed.length > 0) {
      for (const c of failed) {
        log.error(`${c.name}: ${c.detail}${c.fix ? ` — Fix: ${c.fix}` : ""}`);
      }
      throw new Error("Doctor checks failed; refusing to start operator.");
    }
  }

  const store = new OperatorStore(config.dataDir, config.deployBlock);
  await store.load();
  await chain.rebuildFromChain(store, keys, config.deployBlock, log);

  const resolveKem =
    opts.resolveKem ??
    createDefaultKemResolver(
      config,
      keys,
      chain.operatorAddress,
      opts.extraKemKeys,
    );

  const submitter = new Submitter();
  let lastCutAt = Date.now();

  async function tickBatcher(): Promise<void> {
    if (store.state.stopped || submitter.inFlight) return;
    if (
      !shouldCutBatch(
        store.state.queue.length,
        lastCutAt,
        Date.now(),
        config,
      )
    ) {
      return;
    }
    lastCutAt = Date.now();
    const candidate = await cutBatchCandidate({
      store,
      chain,
      config,
      operatorAddress: chain.operatorAddress,
      resolveKem,
      log,
    });
    if (!candidate) return;
    await submitter.submit({
      candidate,
      keys,
      chain,
      store,
      config,
      log,
    });
  }

  async function pollEvents(): Promise<void> {
    const fromBlock =
      store.state.lastSyncedBlock > 10n
        ? store.state.lastSyncedBlock - 10n
        : config.deployBlock;
    const events = await chain.client.scanEvents({ fromBlock });
    const { finalizedBatches } = await chain.applyEvents(
      events,
      store,
      keys,
      log,
      false,
    );
    for (const batchNo of finalizedBatches) {
      await processFinalizedBatch(batchNo, store, chain, config, log);
    }
  }

  const server = createOperatorServer({ config, store, chain, log });
  await new Promise<void>((resolveStart) => {
    server.listen(config.port, "0.0.0.0", () => resolveStart());
  });
  const addr = server.address();
  const actualPort =
    addr && typeof addr === "object" ? addr.port : config.port;
  log.ok(`operator listening on http://127.0.0.1:${actualPort}`);

  const batchTimer = setInterval(() => {
    tickBatcher().catch((err) => {
      log.error(
        `Batcher error: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }, 1000);

  const pollTimer = setInterval(() => {
    pollEvents().catch((err) => {
      log.error(
        `Event poll error: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }, 2000);

  return {
    config,
    store,
    chain,
    log,
    port: actualPort,
    tickBatcher,
    pollEvents,
    async stop() {
      clearInterval(batchTimer);
      clearInterval(pollTimer);
      await new Promise<void>((resolveClose) => {
        server.close(() => resolveClose());
      });
    },
  };
}

const isMain =
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/"));

if (isMain) {
  startOperator()
    .then((op) => {
      const shutdown = () => {
        op.stop().finally(() => process.exit(0));
      };
      process.on("SIGINT", shutdown);
      process.on("SIGTERM", shutdown);
    })
    .catch((err) => {
      process.stderr.write(
        `${err instanceof Error ? err.message : String(err)}\n`,
      );
      process.exit(1);
    });
}
