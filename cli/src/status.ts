/** One screen while recording: contract, operator + bond, head, pending batches, last alerts. */
import pc from "picocolors";
import { formatEther } from "viem";
import { makeCtx } from "./lib/common.js";
import { loadEnv, parseFlags } from "./lib/env.js";
import { short } from "./lib/narrate.js";

async function render(): Promise<string> {
  const env = loadEnv(parseFlags().network);
  const ctx = makeCtx(env);
  const lines: string[] = [];
  const row = (k: string, v: string) => lines.push(`  ${pc.dim(k.padEnd(14))} ${v}`);

  lines.push(`${pc.magenta("◐")} ${pc.bold("Kage status")} ${pc.dim(env.network)}`, "");
  row("Settlement", env.settlement);
  row("Mock USDC", env.asset);
  const [info, head, now, window] = await Promise.all([
    ctx.user.getOperatorInfo(),
    ctx.user.getHead(),
    ctx.user.getChainTime(),
    ctx.user.challengeWindow(),
  ]);
  const bonded = info.bond >= info.minBond;
  row("Operator", `${short(info.operator)} · bond ${(bonded ? pc.green : pc.red)(`${formatEther(info.bond)} QOR`)}`);
  row("Head", `#${head.batchNo} ${pc.dim(short(head.headerHash, 8))}`);
  row("Window", `${window}s`);

  lines.push("", pc.bold("  Pending batches"));
  let any = false;
  for (let n = head.batchNo; n >= 1n && n > head.batchNo - 10n; n--) {
    const b = await ctx.user.getBatch(n);
    if (b.status !== "pending") continue;
    any = true;
    const left = Number(b.windowEndsAt - now);
    lines.push(`  #${n} · ${b.leafCount} leaves · ${left > 0 ? `${left}s left` : pc.yellow("window over, awaiting finalize")}`);
  }
  if (!any) lines.push(pc.dim("  none"));

  lines.push("", pc.bold("  Last alerts"));
  try {
    const { alerts } = await ctx.watchtower.alerts(5);
    if (!alerts.length) lines.push(pc.dim("  none"));
    for (const a of alerts) {
      const color = a.kind.startsWith("breach") || a.kind === "slashed" ? pc.red : a.kind === "invalid-payload" ? pc.yellow : pc.green;
      lines.push(`  ${pc.dim(new Date(a.at).toTimeString().slice(0, 8))} ${color(a.kind.padEnd(17))} ${a.text}`);
    }
  } catch {
    lines.push(pc.yellow("  Watchtower unreachable"));
  }
  return lines.join("\n");
}

async function main(): Promise<void> {
  const watch = process.argv.includes("--watch");
  do {
    const out = await render().catch((e) => pc.red(String(e instanceof Error ? e.message : e)));
    if (watch && process.stdout.isTTY) process.stdout.write("\x1b[2J\x1b[H");
    process.stdout.write(out + "\n");
    if (watch) await new Promise((r) => setTimeout(r, 3000));
  } while (watch);
}

void main();
