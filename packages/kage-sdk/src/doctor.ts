import { createPublicClient, formatEther, http } from "viem";
import { DIANA_CHAIN_ID } from "./constants.js";
import { getEvmWindowStatus, keyStatus } from "./pq.js";
import type { Address, PqMode } from "./types.js";

export interface DoctorCheck {
  name: string;
  ok: boolean;
  detail: string;
  fix?: string;
}

export interface DoctorOptions {
  rpcUrl: string;
  restUrl: string;
  chainId?: number;
  settlementAddress?: Address;
  accountAddress?: string;
  /** qor1… form of the account for the REST checks (PQ key, EVM window). Defaults to accountAddress. */
  cosmosAddress?: string;
  pqMode?: PqMode;
  /** false: a missing KAGE_SETTLEMENT_ADDRESS is fine (before the deploy). */
  requireSettlement?: boolean;
  requireEvmWindow?: boolean;
  requireRegisteredPqKey?: boolean;
}

export async function runDoctorChecks(
  opts: DoctorOptions,
): Promise<DoctorCheck[]> {
  const checks: DoctorCheck[] = [];
  const expectedChainId = opts.chainId ?? DIANA_CHAIN_ID;
  const pqMode = opts.pqMode ?? "real";

  // 1. Node >= 20
  const major = Number(process.versions.node.split(".")[0]);
  checks.push({
    name: "Node.js >= 20",
    ok: major >= 20,
    detail: `v${process.versions.node}`,
    fix: major >= 20 ? undefined : "Install Node.js 20 or newer.",
  });

  // 2. RPC reachable + 3. Chain id
  const client = createPublicClient({ transport: http(opts.rpcUrl) });
  let chainIdOk = false;
  try {
    const id = await client.getChainId();
    checks.push({
      name: "RPC reachable",
      ok: true,
      detail: opts.rpcUrl,
    });
    chainIdOk = id === expectedChainId;
    checks.push({
      name: `Chain ID is ${expectedChainId}`,
      ok: chainIdOk,
      detail: `got ${id}`,
      fix: chainIdOk
        ? undefined
        : `Point KAGE_RPC_URL to chain ${expectedChainId} (or set KAGE_CHAIN_ID=${id}).`,
    });
  } catch (err) {
    checks.push({
      name: "RPC reachable",
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
      fix: "Check KAGE_RPC_URL or your network connection.",
    });
    checks.push({
      name: `Chain ID is ${expectedChainId}`,
      ok: false,
      detail: "skipped (RPC unreachable)",
      fix: "Fix RPC connectivity first.",
    });
  }

  // 4. Account has test QOR
  if (opts.accountAddress && opts.accountAddress.startsWith("0x")) {
    try {
      const bal = await client.getBalance({
        address: opts.accountAddress as Address,
      });
      const hasQor = bal > 0n;
      checks.push({
        name: "Account has test QOR",
        ok: hasQor,
        detail: `${formatEther(bal)} QOR`,
        fix: hasQor ? undefined : "Request testnet QOR from the Diana faucet.",
      });
    } catch {
      checks.push({
        name: "Account has test QOR",
        ok: false,
        detail: "failed to query balance",
        fix: "Check account address and RPC.",
      });
    }
  } else {
    checks.push({
      name: "Account has test QOR",
      ok: false,
      detail: "Account address not set",
      fix: "Configure your account private key or KAGE_ACCOUNT_ADDRESS.",
    });
  }

  // 5. PQ key registered (skipped/ok in mock mode)
  if (pqMode === "mock") {
    checks.push({
      name: "PQ key registered",
      ok: true,
      detail: "mock mode (MockPqVerifier)",
    });
  } else if (opts.cosmosAddress ?? opts.accountAddress) {
    try {
      const status = await keyStatus((opts.cosmosAddress ?? opts.accountAddress)!, {
        restUrl: opts.restUrl,
      });
      const ok = status === "registered";
      checks.push({
        name: "PQ key registered",
        ok: opts.requireRegisteredPqKey === false ? true : ok,
        detail: status,
        fix: ok ? undefined : "Run `kage register-key`.",
      });
    } catch {
      checks.push({
        name: "PQ key registered",
        ok: false,
        detail: "REST check failed",
        fix: "Check KAGE_REST_URL or run `kage register-key`.",
      });
    }
  } else {
    checks.push({
      name: "PQ key registered",
      ok: false,
      detail: "KAGE_ACCOUNT_ADDRESS not set",
      fix: "Set KAGE_ACCOUNT_ADDRESS in .env.",
    });
  }

  // 6. EVM window open (skipped/ok in mock mode)
  if (pqMode === "mock") {
    checks.push({
      name: "EVM window open",
      ok: true,
      detail: "mock mode",
    });
  } else if (opts.cosmosAddress ?? opts.accountAddress) {
    try {
      const win = await getEvmWindowStatus((opts.cosmosAddress ?? opts.accountAddress)!, {
        restUrl: opts.restUrl,
      });
      const ok = Boolean(win.found && win.live);
      checks.push({
        name: "EVM window open",
        ok: opts.requireEvmWindow === false ? true : ok,
        detail: ok
          ? `until block ${win.expiryHeight} · ${win.maxTxs - win.usedTxs} txs · ${(Number(win.maxValue - win.usedValue) / 1e6).toFixed(2)} QOR left`
          : "closed or not found",
        fix: ok ? undefined : "Open an EVM authorization window before writes.",
      });
    } catch {
      checks.push({
        name: "EVM window open",
        ok: false,
        detail: "REST check failed",
        fix: "Check KAGE_REST_URL.",
      });
    }
  } else {
    checks.push({
      name: "EVM window open",
      ok: false,
      detail: "KAGE_ACCOUNT_ADDRESS not set",
      fix: "Set KAGE_ACCOUNT_ADDRESS in .env.",
    });
  }

  // 7. KageSettlement has code
  if (opts.settlementAddress) {
    try {
      const code = await client.getCode({ address: opts.settlementAddress });
      const ok = Boolean(code && code !== "0x");
      checks.push({
        name: "KageSettlement contract",
        ok,
        detail: ok ? opts.settlementAddress : "no bytecode at address",
        fix: ok
          ? undefined
          : "Deploy KageSettlement or update KAGE_SETTLEMENT_ADDRESS.",
      });
    } catch {
      checks.push({
        name: "KageSettlement contract",
        ok: false,
        detail: "RPC error",
        fix: "Check KAGE_SETTLEMENT_ADDRESS and RPC.",
      });
    }
  } else if (opts.requireSettlement === false) {
    checks.push({
      name: "KageSettlement contract",
      ok: true,
      detail: "not deployed yet (skipped)",
    });
  } else {
    checks.push({
      name: "KageSettlement contract",
      ok: false,
      detail: "KAGE_SETTLEMENT_ADDRESS not set",
      fix: "Set KAGE_SETTLEMENT_ADDRESS in .env.",
    });
  }

  return checks;
}
