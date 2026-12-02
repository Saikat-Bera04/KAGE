/**
 * A complete Kage on this machine, no testnet:
 *
 *   tsx scripts/local-stack.ts up      Anvil (9800, 1 s blocks) → forge script DeployLocal
 *                                      (30 s window, 30 s claim, 20 ETH bond, 1,000 mUSDC to
 *                                      the user) → operator :8787, watchtower :8788,
 *                                      agent :8789 (PQ_MODE=mock, DEMO_MODE=1,
 *                                      LLM_PROVIDER=rules) → operator bonded
 *   tsx scripts/local-stack.ts down    stops everything it started
 *   tsx scripts/local-stack.ts status
 *
 * Services reach Anvil through an RPC proxy on :8546 (scripts/lib/rpc-proxy.ts) so the
 * resilience tests can cut the RPC. The stack's state (pids, env, log files) is in
 * data/local/stack.json; logs are in data/local/logs/.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createPublicClient, http, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { createKageClient, generateKeys, setPqMode } from "@kage/sdk";
import { saveKeyFile } from "@kage/sdk/node";
import { isAlive, killTree, portInUse, run, sleep, startDaemon, waitHealth, type Daemon } from "./lib/proc.js";

export const ROOT = resolve(import.meta.dirname, "..");
export const LOCAL_DIR = resolve(ROOT, "data/local");
export const STATE_FILE = resolve(LOCAL_DIR, "stack.json");
export const LOG_DIR = resolve(LOCAL_DIR, "logs");
const KEY_DIR = resolve(ROOT, ".keys/local");
const TSX = resolve(ROOT, "node_modules/tsx/dist/cli.mjs");

/** Anvil's well-known dev keys (mnemonic "test test … junk"): public, worthless, local only. */
export const LOCAL_KEYS = {
  user: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  operator: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  watchtower: "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  agent: "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
  deployer: "0x2a871d0798f97d79848a013d4936a73bf4cc922c825d33c1cf7073dff6d409c6",
} as const;

export const PORTS = { anvil: 8545, proxy: 8546, operator: 8787, watchtower: 8788, agent: 8789 } as const;
export type ServiceName = "operator" | "watchtower" | "agent";
export const SERVICES: ServiceName[] = ["operator", "watchtower", "agent"];

export interface LocalDeployment {
  chainId: number;
  blockNumber: number;
  challengeWindow: number;
  claimPeriod: number;
  minBond: string;
  verifier: Address;
  mockUsdc: Address;
  kageSettlement: Address;
}

export interface StackState {
  startedAt: string;
  rpcUrl: string;
  proxyUrl: string;
  deployment: LocalDeployment;
  env: Record<string, string>;
  daemons: Record<string, Daemon>;
}

export function readState(): StackState | null {
  if (!existsSync(STATE_FILE)) return null;
  return JSON.parse(readFileSync(STATE_FILE, "utf8")) as StackState;
}

function writeState(s: StackState): void {
  writeFileSync(STATE_FILE, JSON.stringify(s, null, 2) + "\n");
}

export const serviceUrl = (name: ServiceName) => `http://127.0.0.1:${PORTS[name]}`;
export const dataDir = (name: ServiceName) => resolve(LOCAL_DIR, name);
export const RECEIPTS_DIR = resolve(LOCAL_DIR, "receipts");

function serviceEnv(dep: LocalDeployment, proxyUrl: string, corsOrigin: string): Record<string, string> {
  return {
    KAGE_RPC_URL: proxyUrl,
    KAGE_CHAIN_ID: "9800",
    KAGE_SETTLEMENT_ADDRESS: dep.kageSettlement,
    KAGE_DEPLOY_BLOCK: String(dep.blockNumber),
    PQ_MODE: "mock",
    DEMO_MODE: "1",
    LLM_PROVIDER: "rules",
    SKIP_DOCTOR: "1",
    AUTO_BOND: "1",
    FINALIZE: "1",
    BATCH_INTERVAL_MS: "5000",
    POLL_MS: "1000",
    LOG_FORMAT: "text",
    CORS_ORIGIN: corsOrigin,
    API_TOKEN: "local-demo-token",
    OPERATOR_API_TOKEN: "local-demo-token",
    OPERATOR_KEYS_FILE: resolve(KEY_DIR, "operator.json"),
    OPERATOR_PRIVATE_KEY: LOCAL_KEYS.operator,
    WATCHTOWER_KEYS_FILE: resolve(KEY_DIR, "watchtower.json"),
    WATCHTOWER_KEM_KEY_FILE: resolve(KEY_DIR, "watchtower.json"),
    WATCHTOWER_PRIVATE_KEY: LOCAL_KEYS.watchtower,
    WATCHTOWER_ADDRESS: privateKeyToAccount(LOCAL_KEYS.watchtower).address,
    AGENT_KEYS_FILE: resolve(KEY_DIR, "agent.json"),
    OPERATOR_URL: serviceUrl("operator"),
    RECEIPTS_DIR,
    KAGE_CLI: resolve(ROOT, "packages/kage-sdk/dist/cli/index.js"),
  };
}

/** The env the CLI demos need for `--network local` (they read process env first). */
export function demoEnv(s: StackState): Record<string, string> {
  return {
    LOCAL_RPC_URL: s.rpcUrl,
    OPERATOR_URL: serviceUrl("operator"),
    WATCHTOWER_URL: serviceUrl("watchtower"),
    AGENT_URL: serviceUrl("agent"),
    API_TOKEN: "local-demo-token",
    PQ_MODE: "mock",
    DEMO_USER_PRIVATE_KEY: LOCAL_KEYS.user,
    DEMO_USER_KEYS_FILE: ".keys/local/user.json",
    OPERATOR_PRIVATE_KEY: LOCAL_KEYS.operator,
    OPERATOR_KEYS_FILE: ".keys/local/operator.json",
    AGENT_KEYS_FILE: ".keys/local/agent.json",
  };
}

function startService(s: StackState, name: ServiceName): Daemon {
  const env = { ...s.env, PORT: String(PORTS[name]), DATA_DIR: dataDir(name) };
  const logFile = resolve(LOG_DIR, `${name}.log`);
  if (name === "agent") {
    const py = resolve(ROOT, "agent/.venv/bin/python");
    return startDaemon(name, existsSync(py) ? py : "python3", ["-m", "kage_agent"], { cwd: resolve(ROOT, "agent"), env, logFile });
  }
  return startDaemon(name, process.execPath, [TSX, "src/index.ts"], { cwd: resolve(ROOT, name), env, logFile });
}

export async function startServiceAndWait(name: ServiceName, timeoutMs = 30_000): Promise<void> {
  const s = readState();
  if (!s) throw new Error("local stack is not up");
  if (s.daemons[name] && isAlive(s.daemons[name]!.pid)) return;
  s.daemons[name] = startService(s, name);
  writeState(s);
  await waitHealth(`${serviceUrl(name)}/health`, timeoutMs);
}

export async function stopService(name: ServiceName): Promise<void> {
  const s = readState();
  const d = s?.daemons[name];
  if (!s || !d) return;
  await killTree(d.pid, 5000);
  delete s.daemons[name];
  writeState(s);
}

export async function restartService(name: ServiceName): Promise<void> {
  await stopService(name);
  await startServiceAndWait(name);
}

/** Blocks the services' RPC (the proxy refuses connections) for `ms`. */
export async function blockRpc(ms: number): Promise<void> {
  const s = readState();
  if (!s) throw new Error("local stack is not up");
  await fetch(`${s.proxyUrl}/__kage/block`, { method: "POST", body: JSON.stringify({ ms }) });
}

export interface UpOptions {
  log?: (msg: string) => void;
  corsOrigin?: string;
}

export async function up(opts: UpOptions = {}): Promise<StackState> {
  const log = opts.log ?? ((m: string) => process.stdout.write(`${m}\n`));
  const existing = readState();
  if (existing && Object.values(existing.daemons).some((d) => isAlive(d.pid))) {
    throw new Error("local stack is already up (npm run stack:down first)");
  }
  for (const [name, port] of Object.entries(PORTS)) {
    if (await portInUse(port)) throw new Error(`port ${port} (${name}) is already in use; stop whatever is on it first`);
  }
  if (!existsSync(resolve(ROOT, "packages/kage-sdk/dist/cli/index.js"))) {
    throw new Error("packages/kage-sdk is not built: npm run build -w @kage/sdk");
  }

  // Fresh chain → fresh service state.
  for (const d of ["operator", "watchtower", "agent", "receipts", "logs"]) rmSync(resolve(LOCAL_DIR, d), { recursive: true, force: true });
  mkdirSync(LOG_DIR, { recursive: true });

  const rpcUrl = `http://127.0.0.1:${PORTS.anvil}`;
  const proxyUrl = `http://127.0.0.1:${PORTS.proxy}`;
  const state: StackState = {
    startedAt: new Date().toISOString(),
    rpcUrl,
    proxyUrl,
    deployment: undefined as unknown as LocalDeployment,
    env: {},
    daemons: {},
  };
  const save = () => writeState(state);

  try {
    log(`1. anvil --chain-id 9800 --block-time 1 on :${PORTS.anvil}`);
    state.daemons.anvil = startDaemon("anvil", "anvil", ["--port", String(PORTS.anvil), "--chain-id", "9800", "--block-time", "1"], {
      cwd: ROOT,
      env: {},
      logFile: resolve(LOG_DIR, "anvil.log"),
    });
    save();
    const pub = createPublicClient({ transport: http(rpcUrl) });
    const deadline = Date.now() + 15_000;
    for (;;) {
      try {
        if ((await pub.getChainId()) === 9800) break;
      } catch {
        /* not up yet */
      }
      if (Date.now() > deadline) throw new Error("anvil did not start (is Foundry installed?)");
      await sleep(200);
    }
    state.daemons.proxy = startDaemon("proxy", process.execPath, [TSX, resolve(ROOT, "scripts/lib/rpc-proxy.ts"), String(PORTS.proxy), rpcUrl], {
      cwd: ROOT,
      env: {},
      logFile: resolve(LOG_DIR, "rpc-proxy.log"),
    });
    save();

    log("2. forge script script/DeployLocal.s.sol (MockPqVerifier, MockUSDC, KageSettlement · 30 s window · 30 s claim · 20 ETH bond)");
    log(`3. mint 1,000 mUSDC to the user ${privateKeyToAccount(LOCAL_KEYS.user).address}`);
    const forge = await run(
      "forge",
      ["script", "script/DeployLocal.s.sol:DeployLocal", "--rpc-url", rpcUrl, "--broadcast", "--slow"],
      {
        cwd: resolve(ROOT, "contracts"),
        env: {
          DEPLOYER_PRIVATE_KEY: LOCAL_KEYS.deployer,
          DEMO_USER_ADDRESS: privateKeyToAccount(LOCAL_KEYS.user).address,
          CHALLENGE_WINDOW: "30",
          CLAIM_PERIOD: "30",
          MIN_BOND: (20n * 10n ** 18n).toString(),
        },
        quiet: true,
        logFile: resolve(LOG_DIR, "deploy.log"),
        timeoutMs: 180_000,
      },
    );
    if (forge.code !== 0) throw new Error(`forge script DeployLocal failed:\n${forge.output.split("\n").slice(-20).join("\n")}`);
    state.deployment = JSON.parse(readFileSync(resolve(ROOT, "contracts/deployments/local.json"), "utf8")) as LocalDeployment;
    log(`   KageSettlement ${state.deployment.kageSettlement} · MockUSDC ${state.deployment.mockUsdc} · deploy block ${state.deployment.blockNumber}`);

    // Role accounts are Anvil's default accounts (10,000 ETH each); top them up anyway in
    // case an earlier run on a long-lived Anvil spent them, and check.
    for (const [role, key] of Object.entries(LOCAL_KEYS)) {
      const addr = privateKeyToAccount(key).address;
      const bal = await pub.getBalance({ address: addr });
      if (bal < 100n * 10n ** 18n) {
        await pub.request({ method: "anvil_setBalance" as never, params: [addr, `0x${(1000n * 10n ** 18n).toString(16)}`] as never });
      }
      log(`   funded ${role.padEnd(10)} ${addr}`);
    }

    setPqMode("mock");
    mkdirSync(KEY_DIR, { recursive: true });
    for (const name of ["operator", "watchtower", "agent", "user"]) {
      const p = resolve(KEY_DIR, `${name}.json`);
      if (!existsSync(p)) await saveKeyFile(p, await generateKeys());
    }

    state.env = serviceEnv(state.deployment, proxyUrl, opts.corsOrigin ?? "http://localhost:3101");
    save();
    log(`4. operator :${PORTS.operator} · watchtower :${PORTS.watchtower} · agent :${PORTS.agent} (PQ_MODE=mock, DEMO_MODE=1, LLM_PROVIDER=rules)`);
    for (const name of SERVICES) {
      state.daemons[name] = startService(state, name);
      save();
    }
    await Promise.all(SERVICES.map((n) => waitHealth(`${serviceUrl(n)}/health`, 30_000)));

    log("5. operator bond");
    const client = createKageClient({ rpcUrl, chainId: 9800, settlementAddress: state.deployment.kageSettlement });
    const bondDeadline = Date.now() + 30_000;
    for (;;) {
      const info = await client.getOperatorInfo();
      if (info.bond >= info.minBond && info.bond > 0n) {
        log(`   bonded ${Number(info.bond / 10n ** 15n) / 1000} ETH (min ${Number(info.minBond / 10n ** 18n)})`);
        break;
      }
      if (Date.now() > bondDeadline) throw new Error("operator did not bond within 30 s (AUTO_BOND)");
      await sleep(500);
    }
    log(`local stack up · logs in ${LOG_DIR}`);
    return state;
  } catch (err) {
    await down({ log: () => undefined });
    throw err;
  }
}

export async function down(opts: { log?: (msg: string) => void } = {}): Promise<void> {
  const log = opts.log ?? ((m: string) => process.stdout.write(`${m}\n`));
  const s = readState();
  if (!s) {
    log("local stack is not running");
    return;
  }
  // Services first (they talk to Anvil), then the proxy and Anvil.
  const order = [...SERVICES, "proxy", "anvil"];
  for (const name of order) {
    const d = s.daemons[name];
    if (!d) continue;
    await killTree(d.pid, 5000);
    log(`stopped ${name} (${d.pid})`);
  }
  rmSync(STATE_FILE, { force: true });
}

async function main(): Promise<void> {
  const cmd = process.argv[2];
  if (cmd === "up") {
    await up();
    process.stdout.write("Stop it with: npm run stack:down\n");
  } else if (cmd === "down") {
    await down();
  } else if (cmd === "status") {
    const s = readState();
    if (!s) return void process.stdout.write("local stack is not running\n");
    for (const [n, d] of Object.entries(s.daemons)) process.stdout.write(`${n.padEnd(11)} pid ${d.pid} ${isAlive(d.pid) ? "running" : "DEAD"} · ${d.logFile}\n`);
  } else {
    process.stdout.write("usage: tsx scripts/local-stack.ts up|down|status\n");
    process.exitCode = 2;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  main().catch((err) => {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 1;
  });
}
