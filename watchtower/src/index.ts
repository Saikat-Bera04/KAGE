import pc from "picocolors";
import { privateKeyToAccount } from "viem/accounts";
import {
  createKageClient,
  ensureEvmWindow,
  runDoctorChecks,
  SDK_VERSION,
  setPqMode,
  type Address,
  type KageClient,
} from "@kage/sdk";
import { loadKeyFile, toQorAddress } from "@kage/sdk/node";
import { createAlertsServer } from "./alerts.js";
import {
  formatConfigSummary,
  loadWatchtowerConfig,
  type WatchtowerConfig,
} from "./config.js";
import { runFinalizerPass } from "./finalizer.js";
import { createLogger, type Logger } from "./log.js";
import { WatchtowerStore } from "./store.js";
import { syncWatchtower } from "./sync.js";

export interface RunningWatchtower {
  config: WatchtowerConfig;
  store: WatchtowerStore;
  client: KageClient;
  address: Address;
  log: Logger;
  port: number;
  tick(): Promise<void>;
  stop(): Promise<void>;
}

export async function startWatchtower(opts: {
  config?: WatchtowerConfig;
  skipDoctor?: boolean;
} = {}): Promise<RunningWatchtower> {
  const config = opts.config ?? loadWatchtowerConfig();
  setPqMode(config.pqMode);
  const log = createLogger("watchtower", config.logFormat);

  if (config.logFormat === "pretty") {
    const glyph =
      process.stdout.isTTY && !process.env.NO_COLOR
        ? `\x1b[38;2;142;240;196m◐\x1b[0m`
        : "◐";
    process.stdout.write(
      `${glyph} kage watchtower ${pc.dim(SDK_VERSION)}\n`,
    );
    for (const [k, v] of formatConfigSummary(config)) {
      process.stdout.write(`  ${pc.dim(k.padEnd(12, " "))} ${v}\n`);
    }
  }

  const keys = await loadKeyFile(config.keysFile);
  const account = privateKeyToAccount(config.privateKey);
  const client = createKageClient({
    rpcUrl: config.rpcUrl,
    chainId: config.chainId,
    settlementAddress: config.settlementAddress,
    account,
  });

  if (!opts.skipDoctor) {
    const checks = await runDoctorChecks({
      rpcUrl: config.rpcUrl,
      restUrl: config.restUrl,
      chainId: config.chainId,
      settlementAddress: config.settlementAddress,
      accountAddress: account.address,
      // The PQC registry and EVM window are keyed by the qor1 address, not the 0x one.
      cosmosAddress: toQorAddress(account.address),
      pqMode: config.pqMode,
    });
    const failed = checks.filter((c) => !c.ok);
    if (failed.length > 0) {
      for (const c of failed) {
        log.error(`${c.name}: ${c.detail}${c.fix ? ` — Fix: ${c.fix}` : ""}`);
      }
      throw new Error("Doctor checks failed; refusing to start watchtower.");
    }
  }

  if (config.pqMode === "real") {
    await ensureEvmWindow({
      address: account.address,
      restUrl: config.restUrl,
    });
  }

  const store = new WatchtowerStore(config.dataDir, config.deployBlock);
  await store.load();

  await syncWatchtower({
    client,
    store,
    kemSecretKey: keys.kem.secretKey,
    deployBlock: config.deployBlock,
    log,
    isCatchup: true,
  });

  const server = createAlertsServer({ config, store });
  await new Promise<void>((resolveStart) => {
    server.listen(config.port, "0.0.0.0", () => resolveStart());
  });
  const addr = server.address();
  const actualPort =
    addr && typeof addr === "object" ? addr.port : config.port;
  log.ok(`watchtower listening on http://127.0.0.1:${actualPort}`);

  let busy = false;
  async function tick(): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      await syncWatchtower({
        client,
        store,
        kemSecretKey: keys.kem.secretKey,
        deployBlock: config.deployBlock,
        log,
        isCatchup: false,
      });
      if (config.finalize) {
        // The contract compares against block.timestamp, so use chain time, not the local clock.
        let nowSeconds: bigint | undefined;
        try {
          const block = await client.publicClient.getBlock({ blockTag: "latest" });
          nowSeconds = block.timestamp;
        } catch {
          nowSeconds = undefined;
        }
        await runFinalizerPass({ client, store, log, nowSeconds });
      }
    } finally {
      busy = false;
    }
  }

  const pollTimer = setInterval(() => {
    tick().catch((err) => {
      log.error(
        `Sync/finalize error: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }, config.pollMs);

  const windowTimer =
    config.pqMode === "real"
      ? setInterval(() => {
          ensureEvmWindow({
            address: account.address,
            restUrl: config.restUrl,
          }).catch(() => {});
        }, 30 * 60 * 1000)
      : null;

  return {
    config,
    store,
    client,
    address: account.address,
    log,
    port: actualPort,
    tick,
    async stop() {
      clearInterval(pollTimer);
      if (windowTimer) clearInterval(windowTimer);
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
  startWatchtower({ skipDoctor: process.env.SKIP_DOCTOR === "1" })
    .then((wt) => {
      const shutdown = () => {
        wt.stop().finally(() => process.exit(0));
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
