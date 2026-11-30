/**
 * The story judges see first: an AI agent pays two suppliers inside its mandate,
 * the batch survives the challenge window, the suppliers are paid and the receipt
 * verifies 7/7 against the chain.
 */
import { keccak256 } from "viem";
import { parseBigIntField, verifyReceipt, type Receipt } from "@kage/sdk";
import { makeCtx, preflight, registerDemoMandate, sealTaskToAgent, units } from "./lib/common.js";
import { loadEnv, parseFlags, txLink } from "./lib/env.js";
import { confirm, DemoFailure, fmtUnits, narrate, short, waitFor } from "./lib/narrate.js";
import { RunLog } from "./lib/runlog.js";
import { ChainWatcher, type AgentTask } from "./lib/services.js";

export const HONEST_TASK = "Pay Supplier A 180 and Supplier B 220 for November.";

async function main(): Promise<void> {
  const flags = parseFlags();
  const env = loadEnv(flags.network);
  const ctx = makeCtx(env);
  const log = new RunLog(env, "honest", flags.log);
  narrate.title(`Kage · honest run · ${env.network === "local" ? "local Anvil" : "QoreChain Diana (9800)"}`);

  try {
    await confirm(`This spends ${env.network} test funds (gas + 500 mUSDC). Continue?`, flags.yes);
    const { agentKey } = await preflight(ctx, { minUsdc: units(500), log });
    const watcher = await ChainWatcher.fromNow(ctx.user);

    const mandate = await registerDemoMandate(ctx, agentKey, log);

    narrate.step("Seal the task to the agent with ML-KEM-1024 (kage task seal)");
    const { envelope, taskRef } = sealTaskToAgent(ctx, HONEST_TASK);
    narrate.ok(`Sealed · taskRef ${short(taskRef, 8)} · ciphertext ${(envelope.length - 2) / 2} bytes, hash ${short(keccak256(envelope), 8)}`);
    narrate.info("From here on only the ciphertext and its hash travel; the text is not printed again.");
    log.fact("taskRef", taskRef);

    await ctx.agent.submitTask({
      mandateId: mandate.id,
      envelope,
      recipients: [
        { label: "Supplier A", address: env.supplierA },
        { label: "Supplier B", address: env.supplierB },
      ],
    });
    narrate.ok("Posted the envelope to the agent");

    const task = await waitFor<AgentTask>("Agent: open → plan → sign → post", async () => {
      const t = await ctx.agent.task(taskRef);
      if (t.status === "failed") throw new DemoFailure(`Agent failed: ${t.error}`);
      return t.status === "sent" ? t : undefined;
    }, { timeoutMs: 90_000 });
    for (const [i, a] of (task.plan?.actions ?? []).entries()) {
      const r = task.results[i];
      narrate.ok(`Planned ${a.amount} → ${a.recipientLabel ?? short(a.recipient)} · signed leaf ${short(r?.leafHash ?? "", 6)} · operator ${r?.operator}${r?.code ? ` ${r.code}` : ""}`);
    }
    if (task.results.some((r) => r.operator !== "queued")) narrate.fail("The operator refused an honest leaf");

    narrate.step("Wait for the operator's ML-DSA-87 signed batch");
    const queued = task.results.length;
    const batches = await waitFor("BatchSubmitted", async () => {
      await watcher.poll();
      const all = watcher.all("BatchSubmitted");
      return all.reduce((n, b) => n + b.leafCount, 0) >= queued ? all : undefined;
    }, { timeoutMs: 120_000 });
    for (const b of batches) {
      log.tx(`Batch #${b.batchNo} submitted`, b.txHash);
      narrate.ok(`Batch #${b.batchNo} · ${b.leafCount} ${b.leafCount === 1 ? "leaf" : "leaves"} · header ${short(b.headerHash, 8)} · ${txLink(env, b.txHash)}`);
    }
    const last = batches[batches.length - 1]!;
    log.fact("batchNo", last.batchNo);
    narrate.info(`Challenge window ends ${new Date(Number(last.windowEndsAt) * 1000).toTimeString().slice(0, 8)}`);

    narrate.step("Challenge window: the watchtower has this long to prove a breach");
    await waitFor("Window open", async () => {
      const now = await ctx.user.getChainTime();
      return now > last.windowEndsAt ? true : undefined;
    }, {
      timeoutMs: (Number(await ctx.user.challengeWindow()) + 180) * 1000,
      intervalMs: 2000,
      render: () => `· ${Math.max(0, Number(last.windowEndsAt) - Math.floor(Date.now() / 1000))}s left`,
    });
    narrate.ok("Window closed with no challenge");

    const batchNos = new Set(batches.map((b) => b.batchNo));
    const finals = await waitFor("BatchFinalized", async () => {
      await watcher.poll();
      const f = watcher.all("BatchFinalized").filter((e) => batchNos.has(e.batchNo));
      return f.length >= batchNos.size ? f : undefined;
    }, { timeoutMs: 180_000, intervalMs: 2000 });
    for (const f of finals) {
      log.tx(`Batch #${f.batchNo} finalized`, f.txHash);
      narrate.ok(`Batch #${f.batchNo} final · ${txLink(env, f.txHash)}`);
    }

    const withdrawals = await waitFor(`Withdrawn × ${queued}`, async () => {
      await watcher.poll();
      const w = watcher.all("Withdrawn").filter((e) => batchNos.has(e.batchNo));
      return w.length >= queued ? w : undefined;
    }, { timeoutMs: 180_000, intervalMs: 2000 });
    for (const w of withdrawals) {
      log.tx(`Withdrawn ${fmtUnits(w.amount)} to ${short(w.recipient)}`, w.txHash);
      const label = w.recipient.toLowerCase() === env.supplierA.toLowerCase() ? "Supplier A" : "Supplier B";
      const bal = await ctx.user.tokenBalance(env.asset, w.recipient);
      narrate.ok(`${label} paid ${fmtUnits(w.amount)} · balance now ${fmtUnits(bal)} mUSDC · ${txLink(env, w.txHash)}`);
    }

    narrate.step("Verify the receipt against the chain (verifyReceipt)");
    const raw = await waitFor("Receipt from the operator", async () => {
      try {
        return (await ctx.operator.receipt(taskRef)) as unknown as Receipt & { batchNo: string };
      } catch {
        return undefined;
      }
    }, { timeoutMs: 60_000 });
    const verified = await verifyReceipt({ ...raw, batchNo: parseBigIntField(raw.batchNo) }, ctx.user, {
      nowSeconds: await ctx.user.getChainTime(),
      onCheck(c) {
        if (c.ok) narrate.ok(`[${c.id}/7] ${c.label}${c.detail ? ` · ${c.detail}` : ""}`);
        else narrate.breach(`[${c.id}/7] ${c.label}${c.detail ? ` · ${c.detail}` : ""}`);
      },
    });
    const passed = verified.checks.filter((c) => c.ok).length;
    log.fact("receiptChecks", `${passed}/7`);
    if (passed !== 7) narrate.fail(`${passed}/7 verified`);
    narrate.closing("7/7 verified");

    const file = log.save(true);
    if (file) narrate.info(`Run log: ${file}`);
    process.exit(0);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!(err instanceof DemoFailure)) narrate.breach(msg);
    const file = log.save(false, msg);
    if (file) narrate.info(`Run log (failed): ${file}`);
    process.exit(1);
  }
}

void main();
