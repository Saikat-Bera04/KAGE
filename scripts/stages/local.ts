/**
 * Stage 5: a complete Kage on this machine (scripts/local-stack.ts), the three demos
 * asserted on their run logs and on the chain, the services' e2e tests, and a receipt
 * verified by a process that cannot see the services.
 */
import { copyFileSync, existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, resolve } from "node:path";
import { createPublicClient, formatEther, http, type Address, type Hex } from "viem";
import { createKageClient, MockUsdcAbi, type KageClient } from "@kage/sdk";
import { parseVitestJson } from "../lib/parsers.js";
import { c, tailFile } from "../lib/proc.js";
import { ROOT, type Stage, type StageCtx } from "../lib/stage.js";
import { ensureDir, P, readJson, tail } from "../lib/tools.js";
import { demoEnv, LOG_DIR, readState, RECEIPTS_DIR, SERVICES, serviceUrl, up, type StackState } from "../local-stack.js";

export const RUNS_DIR = resolve(ROOT, "cli/runs");
export const SUPPLIER_A: Address = "0xa11ce00000000000000000000000000000000001";
export const SUPPLIER_B: Address = "0xb0b0000000000000000000000000000000000002";
export const ATTACKER: Address = "0xa77AC40000000000000000000000000000000001";

export interface RunLog {
  name: string;
  network: string;
  ok: boolean;
  startedAt: string;
  txs: Array<{ label: string; hash: Hex; url: string }>;
  facts: Record<string, unknown>;
  error?: string;
}

/** Newest run log for `name` on `network` written after `sinceMs`. */
export function newRunLog(network: string, name: string, sinceMs: number): { file: string; log: RunLog } | null {
  if (!existsSync(RUNS_DIR)) return null;
  const files = readdirSync(RUNS_DIR)
    .filter((f) => f.endsWith(`-${network}-${name}.json`))
    .map((f) => resolve(RUNS_DIR, f))
    .filter((f) => statSync(f).mtimeMs >= sinceMs - 1000)
    .sort();
  const file = files.pop();
  return file ? { file, log: readJson<RunLog>(file) } : null;
}

export function stackClient(s: StackState): KageClient {
  return createKageClient({ rpcUrl: s.rpcUrl, chainId: 9800, settlementAddress: s.deployment.kageSettlement, deployBlock: BigInt(s.deployment.blockNumber) });
}

export async function usdcBalance(s: StackState, who: Address): Promise<bigint> {
  const pub = createPublicClient({ transport: http(s.rpcUrl) });
  return pub.readContract({ address: s.deployment.mockUsdc, abi: MockUsdcAbi, functionName: "balanceOf", args: [who] });
}

/** Runs a cli/ demo script against the local stack. */
export function runDemo(ctx: StageCtx, s: StackState, script: string, extra: string[] = [], timeoutMs = 240_000) {
  return ctx.exec(script, process.execPath, [P.tsx, resolve(ROOT, "cli/src", `${script}.ts`), "--network", "local", "--yes", ...extra], {
    cwd: ROOT,
    env: { ...demoEnv(s), NO_COLOR: "1" },
    timeoutMs,
    logFile: resolve(ctx.dir, `${script}.log`),
  });
}

export async function operatorPost(path: string, body: unknown = {}): Promise<Record<string, unknown>> {
  const res = await fetch(`${serviceUrl("operator")}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer local-demo-token" },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(`POST ${path}: HTTP ${res.status} ${JSON.stringify(json)}`);
  return json;
}

/** Brings the stack up (if needed) while streaming the service logs with prefixes. */
export async function ensureStack(ctx: StageCtx): Promise<StackState> {
  const existing = readState();
  if (existing) return existing;
  return up({ log: (m) => ctx.log(c.dim(`[stack] ${m}`)), corsOrigin: "http://localhost:3101" });
}

export function tailServices(quiet: boolean): () => void {
  const colors: Record<string, (s: string) => string> = { operator: c.violet, watchtower: c.green, agent: c.yellow };
  const stops = SERVICES.map((n) => tailFile(resolve(LOG_DIR, `${n}.log`), `  │ ${colors[n]!(`[${n}]`.padEnd(12))}`, quiet));
  return () => stops.forEach((s) => s());
}

export function saveStackArtefacts(ctx: StageCtx): void {
  const dir = ensureDir(resolve(ctx.dir, "logs"));
  if (existsSync(LOG_DIR)) {
    for (const f of readdirSync(LOG_DIR)) {
      copyFileSync(resolve(LOG_DIR, f), resolve(dir, f));
      ctx.artefact(resolve(dir, f));
    }
  }
}

async function gasOf(s: StackState, ctx: StageCtx, txs: RunLog["txs"]): Promise<void> {
  const pub = createPublicClient({ transport: http(s.rpcUrl) });
  for (const t of txs) {
    try {
      const r = await pub.getTransactionReceipt({ hash: t.hash });
      ctx.metric(`tx gas · ${t.label}`, r.gasUsed.toLocaleString("en"));
    } catch {
      /* not a tx on this chain */
    }
  }
}

export const stage5: Stage = {
  id: 5,
  name: "Local end to end",
  gate: true,
  timeoutMs: 10 * 60_000,
  async run(ctx) {
    ensureDir(ctx.dir);
    const since = Date.now();
    const stopTail = tailServices(ctx.flags.ci);
    try {
      let s!: StackState;
      const upOk = await ctx.test("local stack up: anvil 9800 · DeployLocal (30 s window, 30 s claim, 20 ETH bond) · 1,000 mUSDC minted · 3 services healthy · operator bonded", async () => {
        s = await ensureStack(ctx);
        const client = stackClient(s);
        const info = await client.getOperatorInfo();
        const window = await client.challengeWindow();
        if (Number(window) !== 30) throw new Error(`challenge window ${window}`);
        if (info.bond < 20n * 10n ** 18n) throw new Error(`operator bond ${formatEther(info.bond)}`);
        const bal = await usdcBalance(s, demoUser());
        if (bal < 1000n * 10n ** 6n) throw new Error(`user has ${bal} mUSDC base units`);
        return `KageSettlement ${s.deployment.kageSettlement}`;
      });
      if (!upOk) return;
      ctx.artefact(resolve(ROOT, "contracts/deployments/local.json"));
      const client = stackClient(s);

      // 5.1 honest
      const honest = await runDemo(ctx, s, "demo-honest");
      ctx.artefact(resolve(ctx.dir, "demo-honest.log"));
      const h = newRunLog("local", "honest", since);
      await ctx.test("5.1 demo:honest: batch #1 final, Supplier A paid 180, Supplier B paid 220, receipt 7/7 verified", async () => {
        if (honest.code !== 0 || !h?.log.ok) throw new Error(h?.log.error ?? tail(honest.output, 10));
        if (!/7\/7 verified/.test(honest.output)) throw new Error("output does not end with 7/7 verified");
        if (h.log.facts.receiptChecks !== "7/7") throw new Error(`receipt ${h.log.facts.receiptChecks}`);
        if (String(h.log.facts.batchNo) !== "1") throw new Error(`honest batch is #${h.log.facts.batchNo}, expected #1`);
        const b = await client.getBatch(1n);
        if (b.status !== "final") throw new Error(`batch #1 status ${b.status}`);
        const [a, bb] = [await usdcBalance(s, SUPPLIER_A), await usdcBalance(s, SUPPLIER_B)];
        if (a !== 180_000_000n || bb !== 220_000_000n) throw new Error(`balances A ${a}, B ${bb}`);
        return `batch #1 Final · A 180 · B 220 · ${h.log.txs.length} txs`;
      });
      if (h) {
        ctx.artefact(h.file);
        for (const t of h.log.txs) ctx.tx({ label: `honest · ${t.label}`, hash: t.hash, url: t.url });
        await gasOf(s, ctx, h.log.txs);
        // Stage 8 checks that a non-member cannot open this batch's ciphertext.
        const posted = (await client.scanEvents({ fromBlock: BigInt(s.deployment.blockNumber) })).find((e) => e.eventName === "CiphertextPosted" && e.batchNo === 1n);
        if (posted && posted.eventName === "CiphertextPosted") {
          writeFileSync(resolve(ctx.dir, "batch-1-ciphertext.json"), JSON.stringify({ batchNo: "1", prevHeaderHash: `0x${"0".repeat(64)}`, ciphertext: posted.ciphertext }) + "\n");
          ctx.artefact(resolve(ctx.dir, "batch-1-ciphertext.json"));
        }
      }

      // 5.2 attack
      const attack = await runDemo(ctx, s, "demo-attack");
      ctx.artefact(resolve(ctx.dir, "demo-attack.log"));
      const a = newRunLog("local", "attack", since);
      await ctx.test("5.2 demo:attack: operator refused the attacker leaf (422 V2), batch rejected, challenge < 10 s, bond split 10/10, attacker balance 0", async () => {
        if (attack.code !== 0 || !a?.log.ok) throw new Error(a?.log.error ?? tail(attack.output, 10));
        if (!String(a.log.facts.operatorRefusal ?? "").includes("V2")) throw new Error(`operator refusal ${a.log.facts.operatorRefusal}`);
        const caught = Number(a.log.facts.caughtAfterSeconds);
        ctx.metric("attack: challenge confirmed after submission", `${caught} s`);
        if (!(caught < 10)) throw new Error(`challenge after ${caught} s (budget 10 s)`);
        const batchNo = BigInt(String(a.log.facts.batchNo));
        const b = await client.getBatch(batchNo);
        if (b.status !== "rejected") throw new Error(`batch #${batchNo} status ${b.status}`);
        const events = await client.scanEvents({ fromBlock: BigInt(s.deployment.blockNumber) });
        const slash = events.filter((e) => e.eventName === "OperatorSlashed").pop();
        if (!slash || slash.eventName !== "OperatorSlashed") throw new Error("no OperatorSlashed event");
        if (slash.toChallenger !== 10n * 10n ** 18n || slash.toUser !== 10n * 10n ** 18n) throw new Error(`split ${formatEther(slash.toChallenger)}/${formatEther(slash.toUser)}`);
        const stolen = await usdcBalance(s, ATTACKER);
        if (stolen !== 0n) throw new Error(`attacker balance ${stolen}`);
        return `422 ${a.log.facts.operatorRefusal} · batch #${batchNo} Rejected · caught ${caught} s · 10/10 · attacker 0`;
      });
      if (a) {
        ctx.artefact(a.file);
        for (const t of a.log.txs) ctx.tx({ label: `attack · ${t.label}`, hash: t.hash, url: t.url });
        await gasOf(s, ctx, a.log.txs);
      }

      // 5.3 re-bond, requeue, adversarial checks
      await ctx.test("5.3 re-bond the operator and POST /v1/demo/requeue", async () => {
        const rb = await operatorPost("/v1/demo/rebond");
        const rq = await operatorPost("/v1/demo/requeue");
        const info = await client.getOperatorInfo();
        if (info.bond < info.minBond) throw new Error("operator still unbonded");
        return `bonded ${String(rb.bonded)} · requeued ${(rq.requeued as unknown[]).length}, dropped ${(rq.dropped as unknown[]).length}`;
      });
      const attacks = await runDemo(ctx, s, "attacks", [], 360_000);
      ctx.artefact(resolve(ctx.dir, "attacks.log"));
      const at = newRunLog("local", "attacks", since);
      const outcomes = (at?.log.facts.outcomes ?? []) as Array<{ attack: string; expected: string; result: string; ok: boolean }>;
      for (const o of outcomes) {
        const name = o.attack.startsWith("Replay")
          ? `5.3 attack: ${o.attack} → V5 detected; exact replay has no on-chain proof (spec/violations.md), AlreadyPaid blocks a second payout`
          : o.attack.startsWith("Fork")
            ? `5.3 attack: ${o.attack} → V5 proven on chain (replay/fork/gap row)`
            : /proven/.test(o.expected)
              ? `5.3 attack: ${o.attack} → ${o.expected} on chain`
              : `5.3 attack: ${o.attack} → reverts ${o.expected}`;
        ctx.check(name, o.ok, o.result);
      }
      ctx.check(`5.3 demo:attacks: ${outcomes.filter((o) => o.ok).length}/${outcomes.length} attacks stopped`, attacks.code === 0 && outcomes.length >= 10 && outcomes.every((o) => o.ok), at?.log.error ?? tail(attacks.output, 10));
      if (at) {
        ctx.artefact(at.file);
        for (const t of at.log.txs) ctx.tx({ label: `attacks · ${t.label}`, hash: t.hash, url: t.url });
      }
      // Leave the operator bonded for stages 6 and 7.
      await operatorPost("/v1/demo/rebond").catch(() => undefined);

      // 5.4 the services' own e2e tests (their own Anvil on a free port)
      for (const svc of ["operator", "watchtower"] as const) {
        const json = resolve(ctx.dir, `${svc}-e2e.json`);
        const r = await ctx.exec(`${svc} e2e`, process.execPath, [P.vitest, "run", "e2e", "--reporter=default", "--reporter=json", `--outputFile.json=${json}`], { cwd: P[svc], timeoutMs: 240_000 });
        const tests = parseVitestJson(json, `5.4 ${svc} e2e: `);
        ctx.addMany(tests, { echoPassed: true });
        ctx.check(`5.4 npm test -w ${svc} -- e2e`, r.code === 0 && tests.length > 0, tail(r.output, 20));
      }

      // 5.5 verify the honest receipt from a process with no access to the services
      await ctx.test("5.5 kage verify <honest receipt> --rpc http://127.0.0.1:8545 in a separate, isolated process: 7/7 verified", async () => {
        const taskRef = h?.log.facts.taskRef as string | undefined;
        if (!taskRef) throw new Error("no honest taskRef");
        const src = resolve(RECEIPTS_DIR, `${taskRef}.json`);
        if (!existsSync(src)) throw new Error(`no receipt at ${src}`);
        const iso = mkdtempSync(resolve(tmpdir(), "kage-verify-"));
        const receipt = resolve(iso, basename(src));
        copyFileSync(src, receipt);
        copyFileSync(src, resolve(ensureDir(resolve(ctx.dir, "receipts")), basename(src)));
        ctx.artefact(resolve(ctx.dir, "receipts", basename(src)));
        try {
          // Minimal env: no service URLs, no tokens, no keys; cwd outside the repo.
          const r = await ctx.exec("kage verify", process.execPath, [P.kageJs, "verify", receipt, "--rpc", s.rpcUrl, "--address", s.deployment.kageSettlement, "--chain-id", "9800"], {
            cwd: iso,
            env: isolatedEnv(),
          });
          if (r.code !== 0 || !/7\/7 verified/.test(r.output)) throw new Error(tail(r.output, 12));
          return `${taskRef.slice(0, 10)}… 7/7`;
        } finally {
          rmSync(iso, { recursive: true, force: true });
        }
      });
      ctx.note("5.5 passes --address and --chain-id with --rpc: a receipt holds hashes and tx references, not the settlement address.");
    } finally {
      stopTail();
      saveStackArtefacts(ctx);
    }
  },
};

export function demoUser(): Address {
  return "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
}

/** An environment with nothing but PATH/HOME: no service URLs, tokens or keys. */
export function isolatedEnv(): Record<string, string | undefined> {
  const keep = new Set(["PATH", "HOME", "TMPDIR", "LANG"]);
  const out: Record<string, string | undefined> = {};
  for (const k of Object.keys(process.env)) out[k] = keep.has(k) ? process.env[k] : undefined;
  return { ...out, NO_COLOR: "1" };
}
