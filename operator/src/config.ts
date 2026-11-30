import { resolve } from "node:path";
import {
  DIANA_CHAIN_ID,
  DIANA_DEFAULT_EVM_RPC,
  DIANA_DEFAULT_REST,
  KageValidationError,
  qoreToEvmAddress,
  type Address,
  type Hex,
  type PqMode,
} from "@kage/sdk";
import { loadDotEnv } from "@kage/sdk/node";

export interface OperatorConfig {
  rpcUrl: string;
  restUrl: string;
  chainId: number;
  settlementAddress: Address;
  deployBlock: bigint;
  keysFile: string;
  privateKey: Hex;
  watchtowerAddress: Address;
  /** Optional key file whose kem.publicKey is used for WATCHTOWER_ADDRESS (registry fallback). */
  watchtowerKemKeyFile?: string;
  pqMode: PqMode;
  port: number;
  corsOrigin: string;
  apiToken: string;
  batchIntervalMs: number;
  batchMaxLeaves: number;
  maxPayloadBytes: number;
  demoMode: boolean;
  /** Bond minBond on start-up (and on /v1/demo/rebond) if this operator is unbonded. */
  autoBond: boolean;
  receiptsDir: string;
  dataDir: string;
  logFormat: "pretty" | "json";
}

function normalizeEvmAddress(raw: string, field: string): Address {
  const trimmed = raw.trim();
  if (trimmed.startsWith("qor1")) {
    return qoreToEvmAddress(trimmed) as Address;
  }
  if (/^0x[0-9a-fA-F]{40}$/.test(trimmed)) {
    return trimmed as Address;
  }
  throw new KageValidationError(
    `Invalid address for ${field}: ${trimmed}`,
    field,
  );
}

export function loadOperatorConfig(
  overrides: Partial<Record<string, string>> = {},
  cwd: string = process.cwd(),
): OperatorConfig {
  const dotEnv = loadDotEnv(cwd);
  const env = (key: string): string | undefined =>
    overrides[key] ?? process.env[key] ?? dotEnv[key];

  const settlementRaw = env("KAGE_SETTLEMENT_ADDRESS");
  if (!settlementRaw || !/^0x[0-9a-fA-F]{40}$/.test(settlementRaw.trim())) {
    throw new KageValidationError(
      "KAGE_SETTLEMENT_ADDRESS is required and must be a 20-byte hex address",
      "KAGE_SETTLEMENT_ADDRESS",
    );
  }

  const pkRaw = env("OPERATOR_PRIVATE_KEY");
  if (!pkRaw || !/^0x[0-9a-fA-F]{64}$/.test(pkRaw.trim())) {
    throw new KageValidationError(
      "OPERATOR_PRIVATE_KEY is required (32-byte hex private key)",
      "OPERATOR_PRIVATE_KEY",
    );
  }

  const wtRaw = env("WATCHTOWER_ADDRESS");
  if (!wtRaw) {
    throw new KageValidationError(
      "WATCHTOWER_ADDRESS is required",
      "WATCHTOWER_ADDRESS",
    );
  }

  const apiToken = env("API_TOKEN")?.trim() || "";
  if (!apiToken) {
    throw new KageValidationError(
      "API_TOKEN is required for operator write endpoints",
      "API_TOKEN",
    );
  }

  const pqRaw = (env("PQ_MODE") ?? "real").trim().toLowerCase();
  const pqMode: PqMode = pqRaw === "mock" ? "mock" : "real";

  const batchMax = Number(env("BATCH_MAX_LEAVES") ?? "8");
  if (!Number.isInteger(batchMax) || batchMax < 1 || batchMax > 64) {
    throw new KageValidationError(
      "BATCH_MAX_LEAVES must be between 1 and 64",
      "BATCH_MAX_LEAVES",
    );
  }

  return {
    rpcUrl: env("KAGE_RPC_URL")?.trim() || DIANA_DEFAULT_EVM_RPC,
    restUrl: env("KAGE_REST_URL")?.trim() || DIANA_DEFAULT_REST,
    chainId: Number(env("KAGE_CHAIN_ID") ?? DIANA_CHAIN_ID),
    settlementAddress: settlementRaw.trim() as Address,
    deployBlock: BigInt(env("KAGE_DEPLOY_BLOCK") ?? "0"),
    keysFile: resolve(cwd, env("OPERATOR_KEYS_FILE") ?? "../.keys/operator.json"),
    privateKey: pkRaw.trim() as Hex,
    watchtowerAddress: normalizeEvmAddress(wtRaw, "WATCHTOWER_ADDRESS"),
    watchtowerKemKeyFile: env("WATCHTOWER_KEM_KEY_FILE")?.trim()
      ? resolve(cwd, env("WATCHTOWER_KEM_KEY_FILE")!.trim())
      : undefined,
    pqMode,
    port: Number(env("PORT") ?? "8787"),
    corsOrigin: env("CORS_ORIGIN")?.trim() || "http://localhost:3000",
    apiToken,
    batchIntervalMs: Number(env("BATCH_INTERVAL_MS") ?? "15000"),
    batchMaxLeaves: batchMax,
    maxPayloadBytes: Number(env("MAX_PAYLOAD_BYTES") ?? "96000"),
    demoMode: env("DEMO_MODE") === "1",
    autoBond: env("AUTO_BOND") === "1",
    receiptsDir: resolve(cwd, env("RECEIPTS_DIR") ?? "../receipts"),
    dataDir: resolve(cwd, env("DATA_DIR") ?? "./data"),
    logFormat: env("LOG_FORMAT") === "json" ? "json" : "pretty",
  };
}

export function maskSecret(value: string): string {
  if (!value) return "(unset)";
  if (value.length <= 10) return "****";
  return `${value.slice(0, 6)}…${value.slice(-4)}`;
}

export function formatConfigSummary(cfg: OperatorConfig): Array<[string, string]> {
  return [
    ["rpcUrl", cfg.rpcUrl],
    ["chainId", String(cfg.chainId)],
    ["settlement", cfg.settlementAddress],
    ["pqMode", cfg.pqMode],
    ["port", String(cfg.port)],
    ["privateKey", maskSecret(cfg.privateKey)],
    ["apiToken", maskSecret(cfg.apiToken)],
    ["watchtower", cfg.watchtowerAddress],
    ["batchMax", `${cfg.batchMaxLeaves} leaves / ${cfg.batchIntervalMs}ms`],
    ["demoMode", cfg.demoMode ? "enabled" : "disabled"],
    ["autoBond", cfg.autoBond ? "on" : "off"],
  ];
}
