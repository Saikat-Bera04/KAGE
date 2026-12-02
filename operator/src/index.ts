import { readFileSync } from "node:fs";
import pc from "picocolors";
import {
  runDoctorChecks,
  fromHexBytes,
  SDK_VERSION,
  setPqMode,
  type KemPublicKey,
} from "@kage/sdk";
import { loadKeyFile, toQorAddress } from "@kage/sdk/node";
import { cutBatchCandidate, shouldCutBatch } from "./batcher.js";
import { ensureOperatorBond } from "./bond.js";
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
      // The PQC registry and EVM window are keyed by the qor1 address, not the 0x one.
      cosmosAddress: toQorAddress(chain.operatorAddress),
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

  if (config.autoBond) {
    await ensureOperatorBond(chain, keys, log);
  }

  const resolveKem =
    opts.resolveKem ??
    createDefaultKemResolver(
      config,
      keys,
      chain.operatorAddress,
      withWatchtowerKemFile(config, opts.extraKemKeys),
    );

  const submitter = new Submitter();
  let lastCutAt = Date.now();

  async function tickBatcher(): Promise<void> {
    if (store.state.stopped || submitter.inFlight) return;
    if (
      !shouldCutBatch(
        store.state.queue.length,
        // Wait the interval from the first queued leaf (not just the last cut), so
        // leaves posted back to back by one task land in the same batch.
        Math.max(lastCutAt, store.state.queue[0]?.queuedAt ?? 0),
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

  const server = createOperatorServer({ config, store, chain, log, keys });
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
  startOperator({ skipDoctor: process.env.SKIP_DOCTOR === "1" })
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

/** Adds the watchtower's ML-KEM public key from WATCHTOWER_KEM_KEY_FILE, if configured. */
function withWatchtowerKemFile(
  config: OperatorConfig,
  extra: Map<string, KemPublicKey> = new Map(),
): Map<string, KemPublicKey> {
  if (!config.watchtowerKemKeyFile) return extra;
  const raw = JSON.parse(readFileSync(config.watchtowerKemKeyFile, "utf8")) as {
    kem?: { publicKey?: string };
  };
  if (!raw.kem?.publicKey) {
    throw new Error(`${config.watchtowerKemKeyFile} has no kem.publicKey`);
  }
  const out = new Map(extra);
  out.set(config.watchtowerAddress.toLowerCase(), {
    alg: "ML-KEM-1024",
    bytes: fromHexBytes(raw.kem.publicKey as `0x${string}`),
  });
  return out;
}
