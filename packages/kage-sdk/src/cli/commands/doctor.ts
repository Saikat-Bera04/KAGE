import { createPublicClient, formatEther, http } from "viem";
import { DIANA_CHAIN_ID } from "../../constants.js";
import { getEvmWindowStatus, keyStatus } from "../../pq.js";
import type { CliConfig } from "../env.js";
import { styleText, type ColorLevel } from "../intro/color.js";
import { formatMark } from "../ui/table.js";

interface DoctorCheck {
  name: string;
  ok: boolean;
  detail: string;
  fix?: string;
}

export async function runDoctor(
  config: CliConfig,
  color: ColorLevel,
): Promise<number> {
  const checks: DoctorCheck[] = [];

  // 1. Node >= 20
  const major = Number(process.versions.node.split(".")[0]);
  checks.push({
    name: "Node.js >= 20",
    ok: major >= 20,
    detail: `v${process.versions.node}`,
    fix: major >= 20 ? undefined : "Install Node.js 20 or newer.",
  });

  // 2. RPC reachable + 3. Chain id 9800
  const client = createPublicClient({ transport: http(config.rpcUrl) });
  let chainIdOk = false;
  try {
    const id = await client.getChainId();
    checks.push({
      name: "RPC reachable",
      ok: true,
      detail: config.rpcUrl,
    });
    chainIdOk = id === DIANA_CHAIN_ID;
    checks.push({
      name: `Chain ID is ${DIANA_CHAIN_ID}`,
      ok: chainIdOk,
      detail: `got ${id}`,
      fix: chainIdOk
        ? undefined
        : `Point KAGE_RPC_URL to QoreChain Diana (chain ${DIANA_CHAIN_ID}).`,
    });
  } catch (err) {
    checks.push({
      name: "RPC reachable",
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
      fix: "Check KAGE_RPC_URL or your internet connection.",
    });
    checks.push({
      name: `Chain ID is ${DIANA_CHAIN_ID}`,
      ok: false,
      detail: "skipped (RPC unreachable)",
      fix: "Fix RPC connectivity first.",
    });
  }

  // 4. Account has test QOR
  if (config.accountAddress && config.accountAddress.startsWith("0x")) {
    try {
      const bal = await client.getBalance({
        address: config.accountAddress as `0x${string}`,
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
        fix: "Check KAGE_ACCOUNT_ADDRESS and RPC.",
      });
    }
  } else {
    checks.push({
      name: "Account has test QOR",
      ok: false,
      detail: "KAGE_ACCOUNT_ADDRESS not set",
      fix: "Set KAGE_ACCOUNT_ADDRESS in .env.",
    });
  }

  // 5. PQ key registered
  if (config.accountAddress) {
    try {
      const status = await keyStatus(config.accountAddress, {
        restUrl: config.restUrl,
      });
      const ok = status === "registered";
      checks.push({
        name: "PQ key registered",
        ok,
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

  // 6. EVM window open
  if (config.accountAddress) {
    try {
      const win = await getEvmWindowStatus(config.accountAddress, {
        restUrl: config.restUrl,
      });
      const ok = Boolean(win.found && win.live);
      checks.push({
        name: "EVM window open",
        ok,
        detail: ok ? "active" : "closed or not found",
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
  if (config.settlementAddress) {
    try {
      const code = await client.getCode({ address: config.settlementAddress });
      const ok = Boolean(code && code !== "0x");
      checks.push({
        name: "KageSettlement contract",
        ok,
        detail: ok ? config.settlementAddress : "no bytecode at address",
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
  } else {
    checks.push({
      name: "KageSettlement contract",
      ok: false,
      detail: "KAGE_SETTLEMENT_ADDRESS not set",
      fix: "Set KAGE_SETTLEMENT_ADDRESS or pass --address.",
    });
  }

  if (config.json) {
    process.stdout.write(JSON.stringify({ checks }, null, 2) + "\n");
  } else {
    for (const c of checks) {
      const mark = formatMark(c.ok ? "ok" : "fail", color);
      process.stdout.write(
        `  ${mark} ${c.name.padEnd(26, " ")} ${styleText(c.detail, color, "dim")}\n`,
      );
      if (!c.ok && c.fix) {
        process.stdout.write(
          `    ${styleText(`Fix: ${c.fix}`, color, "error")}\n`,
        );
      }
    }
  }

  return checks.every((c) => c.ok) ? 0 : 1;
}
