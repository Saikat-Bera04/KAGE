import { createPublicClient, http } from "viem";
import { runDoctorChecks } from "../../doctor.js";
import { ensureWindow, loadKeyFile, loadKeyFileAccount, nativeNetwork, unifiedAccountFor } from "../../node.js";
import { EXPLORER_BASE_URL } from "../../constants.js";
import type { CliConfig } from "../env.js";
import { styleText, type ColorLevel } from "../intro/color.js";
import { formatMark } from "../ui/table.js";

const MAX_WINDOW_BLOCKS = 17_280n; // @qorechain/evm MAX_EVM_WINDOW_BLOCKS (~7 h at ~1.45 s)

export interface DoctorWindowOpts {
  /** false: only report, never open a window. */
  open: boolean;
  force?: boolean;
  blocks?: bigint;
  maxTxs?: bigint;
  /** QOR the window may spend (value + max fees). Default: 95% of the balance. */
  maxValueQor?: number;
}

/**
 * `kage doctor [--keys role.json] [--no-window] [--renew] [--window-blocks n]
 *              [--window-txs n] [--window-qor n]`
 *
 * With a role key file it checks that account (balance on 0x…, ML-DSA-87 key and EVM
 * window on qor1…) and, unless --no-window, opens or renews the account's EVM window
 * (MsgOpenEVMWindow, hybrid-signed) when it is not live.
 */
export async function runDoctor(config: CliConfig, color: ColorLevel, win: DoctorWindowOpts = { open: true }): Promise<number> {
  let accountAddress = config.accountAddress;
  let cosmosAddress: string | undefined;
  let opened: { txHash?: string; expiryHeight: bigint } | null = null;
  let windowError: string | null = null;
  const info = await loadKeyFileAccount(config.keysFile).catch(() => null);

  if (info) {
    accountAddress = info.evm;
    cosmosAddress = info.cosmos;
    if (win.open) {
      try {
        const keys = await loadKeyFile(config.keysFile);
        const acc = await unifiedAccountFor(info, keys.dsa.publicKey.bytes);
        const pub = createPublicClient({ transport: http(config.rpcUrl) });
        const [balance, height] = await Promise.all([pub.getBalance({ address: info.evm }), pub.getBlockNumber()]);
        const maxValue = win.maxValueQor !== undefined ? BigInt(Math.floor(win.maxValueQor * 1e6)) : (balance / 10n ** 12n) * 95n / 100n;
        if (maxValue > 0n) {
          const r = await ensureWindow(acc, { blocks: win.blocks ?? MAX_WINDOW_BLOCKS, maxTxs: win.maxTxs ?? 200n, maxValue }, {
            net: nativeNetwork({ rest: config.restUrl }),
            currentHeight: height,
            minBlocks: 600n,
            force: win.force,
          });
          if (r.opened) opened = { txHash: r.txHash, expiryHeight: r.expiryHeight };
        }
      } catch (err) {
        windowError = err instanceof Error ? err.message : String(err);
      }
    }
  }

  const checks = await runDoctorChecks({
    rpcUrl: config.rpcUrl,
    restUrl: config.restUrl,
    settlementAddress: config.settlementAddress,
    accountAddress,
    cosmosAddress,
    requireSettlement: info ? false : undefined,
  });
  if (windowError) checks.push({ name: "Open EVM window", ok: false, detail: windowError, fix: "Fund the account and run `kage register-key` first." });

  if (config.json) {
    process.stdout.write(
      JSON.stringify({ account: info ? { evm: info.evm, cosmos: info.cosmos } : undefined, windowOpened: opened ? { txHash: opened.txHash, expiryHeight: opened.expiryHeight.toString() } : null, checks }, null, 2) + "\n",
    );
  } else {
    if (info) process.stdout.write(`  ${styleText(`${info.cosmos} · ${info.evm}`, color, "dim")}\n`);
    if (opened?.txHash) process.stdout.write(`  ${formatMark("ok", color)} EVM window opened until block ${opened.expiryHeight} · ${styleText(`${EXPLORER_BASE_URL}/tx/${opened.txHash}`, color, "dim")}\n`);
    for (const c of checks) {
      const mark = formatMark(c.ok ? "ok" : "fail", color);
      process.stdout.write(`  ${mark} ${c.name.padEnd(26, " ")} ${styleText(c.detail, color, "dim")}\n`);
      if (!c.ok && c.fix) process.stdout.write(`    ${styleText(`Fix: ${c.fix}`, color, "error")}\n`);
    }
  }

  return checks.every((c) => c.ok) ? 0 : 1;
}
