/**
 * npm run dev:all [-- --network local] [--no-frontend]
 *
 * Starts operator + watchtower + agent + frontend with coloured prefixes.
 *
 *   --network diana (default): every service reads the repo-root .env (see .env.example).
 *   --network local: boots Anvil (chain id 9800), deploys the compiled MockPqVerifier,
 *     MockUSDC and KageSettlement (30 s challenge window), writes
 *     contracts/deployments/local.json, creates .keys/local/*.json and runs every
 *     service against it with PQ_MODE=mock. Then: npm run demo:honest -- --network local
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { privateKeyToAccount } from "viem/accounts";
import { generateKeys, setPqMode } from "@kage/sdk";
import { loadDotEnv, saveKeyFile } from "@kage/sdk/node";
import { ANVIL_KEYS, AnvilKageChain } from "../operator/test/anvil-chain.js";

const ROOT = resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const network = args.includes("--network") ? args[args.indexOf("--network") + 1] : "diana";
const withFrontend = !args.includes("--no-frontend");

const rgb = (r: number, g: number, b: number) => (s: string) =>
  process.stdout.isTTY ? `\x1b[38;2;${r};${g};${b}m${s}\x1b[0m` : s;
const COLORS = {
  anvil: rgb(160, 160, 160),
  operator: rgb(155, 140, 255),
  watchtower: rgb(142, 240, 196),
  agent: rgb(255, 196, 120),
  frontend: rgb(120, 190, 255),
};

const children: ChildProcess[] = [];

function start(
  name: keyof typeof COLORS,
  cmd: string,
  cmdArgs: string[],
  cwd: string,
  env: Record<string, string>,
): ChildProcess {
  const child = spawn(cmd, cmdArgs, {
    cwd,
    env: { ...process.env, ...env, FORCE_COLOR: "1" },
    stdio: ["ignore", "pipe", "pipe"],
    shell: process.platform === "win32",
  });
  const prefix = COLORS[name](`[${name}]`.padEnd(12));
  const pipe = (stream: NodeJS.ReadableStream, out: NodeJS.WriteStream) => {
    let buf = "";
    stream.on("data", (chunk: Buffer) => {
      buf += chunk.toString("utf8");
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() ?? "";
      for (const line of lines) out.write(`${prefix} ${line}\n`);
    });
  };
  pipe(child.stdout!, process.stdout);
  pipe(child.stderr!, process.stderr);
  child.on("exit", (code) => process.stdout.write(`${prefix} exited (${code})\n`));
  children.push(child);
  return child;
}

const PATH_VARS = [
  "OPERATOR_KEYS_FILE",
  "WATCHTOWER_KEYS_FILE",
  "WATCHTOWER_KEM_KEY_FILE",
  "AGENT_KEYS_FILE",
  "RECEIPTS_DIR",
];

function absolutize(env: Record<string, string>): Record<string, string> {
  const out = { ...env };
  for (const k of PATH_VARS) if (out[k]) out[k] = resolve(ROOT, out[k]!);
  return out;
}

async function localStack(): Promise<Record<string, string>> {
  setPqMode("mock");
  const chain = new AnvilKageChain({ port: 8545, challengeWindow: 30n, blockTime: 1 });
  process.stdout.write(`${COLORS.anvil("[anvil]".padEnd(12))} starting on :8545 and deploying contracts…\n`);
  await chain.start();
  const dep = chain.deployment();
  mkdirSync(resolve(ROOT, "contracts/deployments"), { recursive: true });
  writeFileSync(
    resolve(ROOT, "contracts/deployments/local.json"),
    JSON.stringify(
      {
        chainId: 9800,
        blockNumber: Number(dep.deployBlock),
        verifier: dep.verifier,
        mockUsdc: dep.mockUsdc,
        kageSettlement: dep.settlement,
      },
      null,
      2,
    ) + "\n",
  );
  process.stdout.write(
    `${COLORS.anvil("[anvil]".padEnd(12))} KageSettlement ${dep.settlement} · MockUSDC ${dep.mockUsdc} · window 30 s\n`,
  );
  process.on("exit", () => void chain.stop());

  const keyDir = resolve(ROOT, ".keys/local");
  mkdirSync(keyDir, { recursive: true });
  for (const name of ["operator", "watchtower", "agent", "user"]) {
    const p = resolve(keyDir, `${name}.json`);
    if (!existsSync(p)) await saveKeyFile(p, await generateKeys());
  }
  const dataDir = resolve(ROOT, "data/local");
  return {
    KAGE_RPC_URL: dep.rpcUrl,
    KAGE_CHAIN_ID: "9800",
    KAGE_SETTLEMENT_ADDRESS: dep.settlement,
    KAGE_DEPLOY_BLOCK: dep.deployBlock.toString(),
    PQ_MODE: "mock",
    SKIP_DOCTOR: "1",
    OPERATOR_KEYS_FILE: resolve(keyDir, "operator.json"),
    OPERATOR_PRIVATE_KEY: ANVIL_KEYS.operator,
    WATCHTOWER_KEYS_FILE: resolve(keyDir, "watchtower.json"),
    WATCHTOWER_KEM_KEY_FILE: resolve(keyDir, "watchtower.json"),
    WATCHTOWER_PRIVATE_KEY: ANVIL_KEYS.watchtower,
    WATCHTOWER_ADDRESS: privateKeyToAccount(ANVIL_KEYS.watchtower).address,
    AGENT_KEYS_FILE: resolve(keyDir, "agent.json"),
    API_TOKEN: "local-demo-token",
    DEMO_MODE: "1",
    AUTO_BOND: "1",
    BATCH_INTERVAL_MS: "5000",
    RECEIPTS_DIR: resolve(dataDir, "receipts"),
    KAGE_DATA_ROOT: dataDir,
    NEXT_PUBLIC_KAGE_MODE: "live",
    NEXT_PUBLIC_EVM_RPC: dep.rpcUrl,
    NEXT_PUBLIC_SETTLEMENT_ADDRESS: dep.settlement,
    NEXT_PUBLIC_MOCK_USDC_ADDRESS: dep.mockUsdc,
    NEXT_PUBLIC_DEPLOY_BLOCK: dep.deployBlock.toString(),
    NEXT_PUBLIC_EXPLORER_URL: "",
    NEXT_PUBLIC_RECIPIENT_LABELS:
      "0xa11ce00000000000000000000000000000000001=Supplier A,0xb0b0000000000000000000000000000000000002=Supplier B",
  };
}

async function main(): Promise<void> {
  const base: Record<string, string> =
    network === "local" ? await localStack() : absolutize(loadDotEnv(ROOT));
  const dataRoot = base.KAGE_DATA_ROOT ?? resolve(ROOT, "data", network);
  const kageCli = resolve(ROOT, "packages/kage-sdk/dist/cli/index.js");
  if (!existsSync(kageCli)) {
    throw new Error("packages/kage-sdk is not built: run npm run build first");
  }

  start("operator", "npx", ["tsx", "src/index.ts"], resolve(ROOT, "operator"), {
    ...base,
    PORT: "8787",
    DATA_DIR: resolve(dataRoot, "operator"),
  });
  start("watchtower", "npx", ["tsx", "src/index.ts"], resolve(ROOT, "watchtower"), {
    ...base,
    PORT: "8788",
    DATA_DIR: resolve(dataRoot, "watchtower"),
  });

  // Give the operator a moment to bond before the agent starts taking tasks.
  await new Promise((r) => setTimeout(r, 1500));
  const venvPython = resolve(ROOT, "agent/.venv/bin/python");
  start("agent", existsSync(venvPython) ? venvPython : "python3", ["-m", "kage_agent"], resolve(ROOT, "agent"), {
    ...base,
    PORT: "8789",
    OPERATOR_URL: "http://localhost:8787",
    OPERATOR_API_TOKEN: base.API_TOKEN ?? base.OPERATOR_API_TOKEN ?? "",
    KAGE_CLI: kageCli,
  });

  if (withFrontend) {
    start("frontend", "npx", ["next", "dev", "-p", "3000"], resolve(ROOT, "frontend"), {
      ...base,
      NEXT_PUBLIC_OPERATOR_URL: "http://localhost:8787",
      NEXT_PUBLIC_WATCHTOWER_URL: "http://localhost:8788",
      NEXT_PUBLIC_AGENT_URL: "http://localhost:8789",
    });
  }
}

const stop = () => {
  for (const c of children) c.kill("SIGTERM");
  setTimeout(() => process.exit(0), 300);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  stop();
  process.exitCode = 1;
});
