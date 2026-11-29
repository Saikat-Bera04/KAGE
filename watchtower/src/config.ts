import { resolve } from "node:path";
import {
  DIANA_CHAIN_ID,
  DIANA_DEFAULT_EVM_RPC,
  DIANA_DEFAULT_REST,
  KageValidationError,
  type Address,
  type Hex,
  type PqMode,
} from "@kage/sdk";
import { loadDotEnv } from "@kage/sdk/node";

export interface WatchtowerConfig {
  rpcUrl: string;
  restUrl: string;
  chainId: number;
  settlementAddress: Address;
  deployBlock: bigint;
  keysFile: string;
  privateKey: Hex;
  pqMode: PqMode;
  port: number;
  corsOrigin: string;
  pollMs: number;
  finalize: boolean;
  dataDir: string;
  logFormat: "pretty" | "json";
}

export function loadWatchtowerConfig(
  overrides: Partial<Record<string, string>> = {},
  cwd: string = process.cwd(),
): WatchtowerConfig {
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

  const pkRaw = env("WATCHTOWER_PRIVATE_KEY");
  if (!pkRaw || !/^0x[0-9a-fA-F]{64}$/.test(pkRaw.trim())) {
    throw new KageValidationError(
      "WATCHTOWER_PRIVATE_KEY is required (32-byte hex private key)",
      "WATCHTOWER_PRIVATE_KEY",
    );
  }

  const pqRaw = (env("PQ_MODE") ?? "real").trim().toLowerCase();
  const pqMode: PqMode = pqRaw === "mock" ? "mock" : "real";

  return {
    rpcUrl: env("KAGE_RPC_URL")?.trim() || DIANA_DEFAULT_EVM_RPC,
    restUrl: env("KAGE_REST_URL")?.trim() || DIANA_DEFAULT_REST,
    chainId: Number(env("KAGE_CHAIN_ID") ?? DIANA_CHAIN_ID),
    settlementAddress: settlementRaw.trim() as Address,
    deployBlock: BigInt(env("KAGE_DEPLOY_BLOCK") ?? "0"),
    keysFile: resolve(
      cwd,
      env("WATCHTOWER_KEYS_FILE") ?? "../.keys/watchtower.json",
    ),
    privateKey: pkRaw.trim() as Hex,
    pqMode,
    port: Number(env("PORT") ?? "8788"),
    corsOrigin: env("CORS_ORIGIN")?.trim() || "http://localhost:3000",
    pollMs: Number(env("POLL_MS") ?? "2000"),
    finalize: env("FINALIZE") !== "0",
    dataDir: resolve(cwd, env("DATA_DIR") ?? "./data"),
    logFormat: env("LOG_FORMAT") === "json" ? "json" : "pretty",
  };
}

export function maskSecret(value: string): string {
  if (!value) return "(unset)";
  if (value.length <= 10) return "****";
  return `${value.slice(0, 6)}…${value.slice(-4)}`;
}

export function formatConfigSummary(
  cfg: WatchtowerConfig,
): Array<[string, string]> {
  return [
    ["rpcUrl", cfg.rpcUrl],
    ["chainId", String(cfg.chainId)],
    ["settlement", cfg.settlementAddress],
    ["pqMode", cfg.pqMode],
    ["port", String(cfg.port)],
    ["privateKey", maskSecret(cfg.privateKey)],
    ["pollMs", String(cfg.pollMs)],
    ["finalize", cfg.finalize ? "enabled" : "disabled"],
  ];
}
