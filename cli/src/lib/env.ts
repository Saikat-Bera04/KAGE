import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getAddress } from "viem";
import { DIANA_DEFAULT_EVM_RPC, DIANA_DEFAULT_REST, type Address, type Hex } from "@kage/sdk";
import { loadDotEnv } from "@kage/sdk/node";

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
export const RUNS_DIR = resolve(REPO_ROOT, "cli/runs");

export type Network = "diana" | "local";

export interface Flags {
  network: Network;
  yes: boolean;
  log: boolean;
}

export function parseFlags(argv = process.argv.slice(2)): Flags {
  const i = argv.indexOf("--network");
  const network = (i >= 0 ? argv[i + 1] : undefined) ?? "diana";
  if (network !== "diana" && network !== "local") {
    throw new Error(`--network must be diana or local (got ${network})`);
  }
  return { network, yes: argv.includes("--yes"), log: !argv.includes("--no-log") };
}

export interface Deployment {
  chainId: number;
  blockNumber: number;
  verifier: Address;
  mockUsdc: Address;
  kageSettlement: Address;
  deployTx?: Hex;
}

/** Anvil dev keys used only for --network local (well-known, worthless). */
const LOCAL_DEFAULTS: Record<string, string> = {
  KAGE_RPC_URL: "http://127.0.0.1:8545",
  DEMO_USER_PRIVATE_KEY: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  OPERATOR_PRIVATE_KEY: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  DEMO_USER_KEYS_FILE: ".keys/local/user.json",
  OPERATOR_KEYS_FILE: ".keys/local/operator.json",
  AGENT_KEYS_FILE: ".keys/local/agent.json",
  API_TOKEN: "local-demo-token",
  PQ_MODE: "mock",
};

export interface DemoEnv {
  network: Network;
  rpcUrl: string;
  restUrl: string;
  chainId: number;
  deployment: Deployment;
  settlement: Address;
  asset: Address;
  deployBlock: bigint;
  operatorUrl: string;
  watchtowerUrl: string;
  agentUrl: string;
  operatorToken: string;
  userPrivateKey: Hex;
  userKeysFile: string;
  operatorPrivateKey?: Hex;
  operatorKeysFile: string;
  agentKeysFile: string;
  agentAddress?: string;
  supplierA: Address;
  supplierB: Address;
  attacker: Address;
  explorer: string;
  pqMode: "real" | "mock";
  get(key: string): string | undefined;
}

export function loadDeployment(network: Network): Deployment {
  const path = resolve(REPO_ROOT, "contracts/deployments", `${network}.json`);
  if (!existsSync(path)) {
    throw new Error(
      network === "local"
        ? `Missing ${path}. Start the local stack first: npm run dev:all -- --network local`
        : `Missing ${path}. Deploy first: cd contracts && forge script script/Deploy.s.sol --rpc-url $DIANA_RPC --broadcast`,
    );
  }
  return JSON.parse(readFileSync(path, "utf8")) as Deployment;
}

export function loadEnv(network: Network): DemoEnv {
  const dot = loadDotEnv(REPO_ROOT);
  const get = (key: string): string | undefined => {
    // On --network local the Anvil defaults beat .env (which holds the Diana set-up);
    // an explicit shell variable still overrides both.
    if (network === "local" && key in LOCAL_DEFAULTS) return process.env[key] || LOCAL_DEFAULTS[key];
    const v = process.env[key] ?? dot[key];
    if (v !== undefined && v !== "") return v;
    return network === "local" ? LOCAL_DEFAULTS[key] : undefined;
  };
  const need = (key: string): string => {
    const v = get(key);
    if (!v) throw new Error(`${key} is not set (see .env.example)`);
    return v;
  };
  const path = (p: string) => resolve(REPO_ROOT, p);
  const deployment = loadDeployment(network);

  return {
    network,
    rpcUrl: (network === "local" ? get("LOCAL_RPC_URL") : undefined) ?? get("KAGE_RPC_URL") ?? DIANA_DEFAULT_EVM_RPC,
    restUrl: get("KAGE_REST_URL") ?? DIANA_DEFAULT_REST,
    chainId: deployment.chainId,
    deployment,
    settlement: getAddress(deployment.kageSettlement),
    asset: getAddress(deployment.mockUsdc),
    deployBlock: BigInt(deployment.blockNumber ?? 0),
    operatorUrl: get("OPERATOR_URL") ?? "http://localhost:8787",
    watchtowerUrl: get("WATCHTOWER_URL") ?? "http://localhost:8788",
    agentUrl: get("AGENT_URL") ?? "http://localhost:8789",
    operatorToken: need("API_TOKEN"),
    userPrivateKey: need("DEMO_USER_PRIVATE_KEY") as Hex,
    userKeysFile: path(need("DEMO_USER_KEYS_FILE")),
    operatorPrivateKey: get("OPERATOR_PRIVATE_KEY") as Hex | undefined,
    operatorKeysFile: path(get("OPERATOR_KEYS_FILE") ?? ".keys/operator.json"),
    agentKeysFile: path(get("AGENT_KEYS_FILE") ?? ".keys/agent.json"),
    agentAddress: get("AGENT_ADDRESS"),
    supplierA: getAddress(get("SUPPLIER_A_ADDRESS") ?? "0xa11ce00000000000000000000000000000000001"),
    supplierB: getAddress(get("SUPPLIER_B_ADDRESS") ?? "0xb0b0000000000000000000000000000000000002"),
    attacker: getAddress(get("ATTACKER_ADDRESS") ?? "0xa77ac40000000000000000000000000000000001"),
    explorer: get("EXPLORER_URL") ?? "https://explore.qore.network",
    pqMode: get("PQ_MODE") === "mock" ? "mock" : "real",
    get,
  };
}

export function txLink(env: DemoEnv, hash: string): string {
  return env.network === "local" ? `local:${hash}` : `${env.explorer}/tx/${hash}`;
}
