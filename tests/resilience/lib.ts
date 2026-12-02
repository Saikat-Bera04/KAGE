/**
 * Helpers for the stage 7 resilience scenarios. They drive the running local stack
 * (scripts/local-stack.ts) through the same code the CLI demos use (cli/src/lib).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Hex } from "viem";
import { decodeBatchPayload, encodeBatchAad, openEnvelope, ZERO_BYTES32, type SettlementEvent } from "@kage/sdk";
import { loadKeyFile } from "@kage/sdk/node";
import { kage, makeCtx, registerDemoMandate, sealTaskToAgent, units, type Ctx } from "../../cli/src/lib/common.js";
import { loadEnv } from "../../cli/src/lib/env.js";
import { RunLog } from "../../cli/src/lib/runlog.js";
import type { AgentTask } from "../../cli/src/lib/services.js";
import { demoEnv, LOG_DIR, readState, serviceUrl, type StackState } from "../../scripts/local-stack.js";

export const SUPPLIER_A = "0xa11ce00000000000000000000000000000000001";
export const SUPPLIER_B = "0xb0b0000000000000000000000000000000000002";
export const ATTACKER = "0xa77AC40000000000000000000000000000000001";

export interface R {
  s: StackState;
  ctx: Ctx;
  agentKey: Hex;
  log: (msg: string) => void;
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function setup(log: (msg: string) => void): Promise<R> {
  const s = readState();
  if (!s) throw new Error("the local stack is not up (npm run stack:up)");
  Object.assign(process.env, demoEnv(s));
  const env = loadEnv("local");
  const ctx = makeCtx(env);
  const h = await ctx.agent.health();
  if (!h.agentKey) throw new Error("agent /health has no agentKey");
  // Plenty of mUSDC for one fresh mandate per scenario.
  const bal = await ctx.user.tokenBalance(env.asset, ctx.userAddress);
  if (bal < units(5000)) await (await ctx.user.mintMockToken(env.asset, ctx.userAddress, units(10_000))).wait();
  return { s, ctx, agentKey: h.agentKey as Hex, log };
}

/** Silences the CLI narration while a helper from cli/src/lib runs. */
async function quiet<T>(fn: () => Promise<T>): Promise<T> {
  const write = process.stdout.write.bind(process.stdout);
  process.stdout.write = (() => true) as typeof process.stdout.write;
  try {
    return await fn();
  } finally {
    process.stdout.write = write;
  }
}

export async function ensureBonded(r: R): Promise<void> {
  const info = await r.ctx.user.getOperatorInfo();
  if (info.bond < info.minBond) await r.ctx.operator.demo("rebond");
}

export async function newMandate(r: R): Promise<Hex> {
  const m = await quiet(() => registerDemoMandate(r.ctx, r.agentKey, new RunLog(r.ctx.env, "resilience", false)));
  r.log(`registered mandate ${m.id.slice(0, 10)}… (500 mUSDC, 250 per payment)`);
  return m.id;
}

/** Seals `text` to the agent, posts it and waits until the agent has signed and posted. */
export async function sendTask(r: R, mandateId: Hex, text: string): Promise<AgentTask> {
  const { envelope, taskRef } = sealTaskToAgent(r.ctx, text);
  await r.ctx.agent.submitTask({
    mandateId,
    envelope,
    recipients: [
      { label: "Supplier A", address: SUPPLIER_A },
      { label: "Supplier B", address: SUPPLIER_B },
    ],
  });
  return waitFor(`agent task ${taskRef.slice(0, 10)}…`, 90_000, async () => {
    const t = await r.ctx.agent.task(taskRef);
    if (t.status === "failed") throw new Error(`agent failed: ${t.error}`);
    return t.status === "sent" ? t : undefined;
  });
}

export async function waitFor<T>(what: string, timeoutMs: number, fn: () => Promise<T | undefined>, intervalMs = 1000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let lastErr = "";
  for (;;) {
    try {
      const v = await fn();
      if (v !== undefined && v !== null && v !== false) return v;
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
      if (/agent failed/.test(lastErr)) throw err;
    }
    if (Date.now() > deadline) throw new Error(`timed out after ${timeoutMs / 1000} s waiting for ${what}${lastErr ? ` (${lastErr})` : ""}`);
    await sleep(intervalMs);
  }
}

export async function head(r: R): Promise<bigint> {
  return r.ctx.user.publicClient.getBlockNumber({ cacheTime: 0 });
}

export async function events(r: R, fromBlock: bigint): Promise<SettlementEvent[]> {
  return r.ctx.user.scanEvents({ fromBlock });
}

export type Ev<N extends SettlementEvent["eventName"]> = Extract<SettlementEvent, { eventName: N }>;

export async function eventsOf<N extends SettlementEvent["eventName"]>(r: R, fromBlock: bigint, name: N): Promise<Array<Ev<N>>> {
  return (await events(r, fromBlock)).filter((e): e is Ev<N> => e.eventName === name);
}

/** Leaf hashes of a posted batch, decrypted with the operator's ML-KEM key (a member). */
export async function leafHashesOf(r: R, batchNo: bigint, ciphertext: Hex, prevHeaderHash?: Hex): Promise<string[]> {
  const keys = await loadKeyFile(r.ctx.env.operatorKeysFile);
  const prev = prevHeaderHash ?? (batchNo > 1n ? (await r.ctx.user.getBatch(batchNo - 1n)).headerHash : ZERO_BYTES32);
  const plain = await openEnvelope(Buffer.from(ciphertext.slice(2), "hex"), keys.kem.secretKey, encodeBatchAad(batchNo, prev));
  return decodeBatchPayload(plain).leaves.map((l) => l.hash.toLowerCase());
}

/** Every leaf hash of every batch submitted since `fromBlock` (a leaf twice = a duplicate submission). */
export async function submittedLeaves(r: R, fromBlock: bigint): Promise<{ batches: number; leaves: string[]; duplicates: string[] }> {
  const evs = await events(r, fromBlock);
  const leaves: string[] = [];
  let batches = 0;
  for (const e of evs) {
    if (e.eventName !== "CiphertextPosted") continue;
    batches++;
    // A batch number reused after a rejection sits on the same previous header.
    leaves.push(...(await leafHashesOf(r, e.batchNo, e.ciphertext)));
  }
  const seen = new Set<string>();
  const duplicates = leaves.filter((l) => (seen.has(l) ? true : (seen.add(l), false)));
  return { batches, leaves, duplicates };
}

export async function waitFinalAndPaid(r: R, batchNo: bigint, leaves: number, fromBlock: bigint, timeoutMs = 150_000): Promise<void> {
  await waitFor(`batch #${batchNo} final`, timeoutMs, async () => (await r.ctx.user.getBatch(batchNo)).status === "final");
  await waitFor(`${leaves} withdrawals from batch #${batchNo}`, 90_000, async () => (await eventsOf(r, fromBlock, "Withdrawn")).filter((w) => w.batchNo === batchNo).length >= leaves);
}

export async function waitReceipt(r: R, taskRef: string): Promise<void> {
  await waitFor(`receipt for ${taskRef.slice(0, 10)}…`, 60_000, async () => {
    try {
      return Boolean(await r.ctx.operator.receipt(taskRef));
    } catch {
      return undefined;
    }
  });
}

export function logText(name: string): string {
  try {
    return readFileSync(resolve(LOG_DIR, `${name}.log`), "utf8");
  } catch {
    return "";
  }
}

export async function postAction(body: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(`${serviceUrl("operator")}/v1/actions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer local-demo-token" },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}

export { kage, units };
