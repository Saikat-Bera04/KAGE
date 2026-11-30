/**
 * Stage 9: QoreChain Diana testnet, real ML-DSA-87 / ML-KEM-1024 (only with --diana).
 * Spends test funds, so it asks first unless --yes.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { createPublicClient, formatEther, http, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { loadDotEnv } from "@kage/sdk/node";
import { killTree, startDaemon, waitHealth, type Daemon } from "../lib/proc.js";
import { ROOT, SkipStage, type Stage, type StageCtx, type TxRef } from "../lib/stage.js";
import { ensureDir, P, readJson, tail } from "../lib/tools.js";
import { newRunLog, type RunLog } from "./local.js";

const EXPLORER = "https://explore.qore.network";
const PATH_VARS = ["OPERATOR_KEYS_FILE", "WATCHTOWER_KEYS_FILE", "WATCHTOWER_KEM_KEY_FILE", "AGENT_KEYS_FILE", "DEMO_USER_KEYS_FILE", "KAGE_KEYS_FILE", "RECEIPTS_DIR"];

const ROLES = [
  { role: "deployer", pk: "DEPLOYER_PRIVATE_KEY", keys: ".keys/deployer.json", min: 2 },
  { role: "operator", pk: "OPERATOR_PRIVATE_KEY", keys: "OPERATOR_KEYS_FILE", min: 25 },
  { role: "watchtower", pk: "WATCHTOWER_PRIVATE_KEY", keys: "WATCHTOWER_KEYS_FILE", min: 2 },
  { role: "agent", pk: "AGENT_PRIVATE_KEY", keys: "AGENT_KEYS_FILE", min: 2 },
  { role: "user", pk: "DEMO_USER_PRIVATE_KEY", keys: "DEMO_USER_KEYS_FILE", min: 2 },
] as const;

function dianaEnv(): Record<string, string> {
  const env = { ...loadDotEnv(ROOT) } as Record<string, string>;
  for (const k of PATH_VARS) if (env[k] && !isAbsolute(env[k]!)) env[k] = resolve(ROOT, env[k]!);
  return env;
}

async function confirm(ctx: StageCtx): Promise<void> {
  if (ctx.flags.yes) return;
  if (!process.stdin.isTTY) throw new SkipStage("stage 9 spends Diana test funds: pass --yes to run it non-interactively");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const a = await rl.question("  Stage 9 spends Diana test QOR and mUSDC and slashes the operator's bond. Continue? [y/N] ");
  rl.close();
  if (!/^y(es)?$/i.test(a.trim())) throw new SkipStage("declined at the prompt");
}

function runDemo(ctx: StageCtx, env: Record<string, string>, script: string, timeoutMs: number) {
  return ctx.exec(script, process.execPath, [P.tsx, resolve(ROOT, "cli/src", `${script}.ts`), "--yes"], {
    cwd: ROOT,
    env: { ...env, NO_COLOR: "1" },
    timeoutMs,
    logFile: resolve(ctx.dir, `${script}.log`),
  });
}

function link(hash: string): string {
  return `[${hash.slice(0, 10)}…${hash.slice(-6)}](${EXPLORER}/tx/${hash})`;
}

/** Fills the README's "Live on Diana" table and requirement map from the run logs. */
function updateReadme(txs: { deploy?: string; honest?: RunLog; attack?: RunLog }): number {
  const path = resolve(ROOT, "README.md");
  let md = readFileSync(path, "utf8");
  const find = (log: RunLog | undefined, re: RegExp) => log?.txs.filter((t) => re.test(t.label)).map((t) => t.hash) ?? [];
  const mandate = find(txs.honest, /^Mandate registered/)[0];
  const batch = find(txs.honest, /submitted$/)[0];
  const finalize = find(txs.honest, /finalized/)[0];
  const withdrawals = find(txs.honest, /^Withdrawn/);
  const attackBatch = find(txs.attack, /compromised/)[0];
  const challenge = find(txs.attack, /^Challenge/)[0];
  const slashed = find(txs.attack, /slashed/)[0];
  const rows: Array<[string, string[]]> = [
    ["KageSettlement", txs.deploy ? [txs.deploy] : []],
    ["Mandate registration", mandate ? [mandate] : []],
    ["Honest batch", batch ? [batch] : []],
    ["Finalize", finalize ? [finalize] : []],
    ["Withdrawals (Supplier A, Supplier B)", withdrawals],
    ["Attack batch (compromised operator)", attackBatch ? [attackBatch] : []],
    ["Watchtower challenge (V2) + operator slashed", [challenge, slashed].filter(Boolean) as string[]],
  ];
  let n = 0;
  for (const [label, hashes] of rows) {
    if (!hashes.length) continue;
    const re = new RegExp(`^\\| ${label.replace(/[()+]/g, "\\$&")} \\|.*\\|$`, "m");
    md = md.replace(re, `| ${label} | ${hashes.map(link).join(" · ")} |`);
    n += hashes.length;
  }
  const map: Array<[string, string | undefined]> = [
    ["Batch tx: _pending honest run_", batch && `Batch tx: ${link(batch)}`],
    ["Withdrawal txs: _pending honest run_", withdrawals.length ? `Withdrawal txs: ${withdrawals.map(link).join(", ")}` : undefined],
    ["Finalize tx: _pending honest run_", finalize && `Finalize tx: ${link(finalize)}`],
    ["Challenge + slash tx: _pending attack run_", challenge && `Challenge + slash tx: ${link(challenge)}`],
    ["Ciphertext in the batch tx: _pending honest run_", batch && `Ciphertext in the batch tx: ${link(batch)}`],
    ["Mandate registration tx: _pending honest run_", mandate && `Mandate registration tx: ${link(mandate)}`],
  ];
  for (const [from, to] of map) if (to) md = md.replace(from, to);
  writeFileSync(path, md);
  return n;
}

export const stage9: Stage = {
  id: 9,
  name: "Diana testnet",
  gate: true,
  timeoutMs: 30 * 60_000 + 10 * 60_000,
  async run(ctx) {
    ensureDir(ctx.dir);
    await confirm(ctx);
    const env = dianaEnv();
    const rpc = env.KAGE_RPC_URL || env.DIANA_RPC || "https://evm-testnet.qore.host";
    const depFile = resolve(ROOT, "contracts/deployments/diana.json");
    const daemons: Daemon[] = [];
    try {
      // 9.1 doctor for every role account
      let dep: { kageSettlement: Address; mockUsdc: Address } | null = null;
      const pub = createPublicClient({ transport: http(rpc) });
      await ctx.test("9.1 contracts/deployments/diana.json exists and KageSettlement has code on Diana", async () => {
        if (!existsSync(depFile)) throw new Error("missing: cd contracts && forge script script/Deploy.s.sol --rpc-url $DIANA_RPC --broadcast");
        dep = readJson(depFile);
        const code = await pub.getCode({ address: dep!.kageSettlement });
        if (!code || code === "0x") throw new Error(`no code at ${dep!.kageSettlement}`);
        const chainId = await pub.getChainId();
        if (chainId !== 9800) throw new Error(`RPC chain id ${chainId}`);
        return `${dep!.kageSettlement} · chain 9800`;
      });
      if (!dep) return;
      const settlement = (dep as { kageSettlement: Address }).kageSettlement;
      let allOk = true;
      for (const r of ROLES) {
        const pk = env[r.pk] as Hex | undefined;
        const keysFile = r.keys.startsWith(".keys/") ? resolve(ROOT, r.keys) : env[r.keys];
        const doc = await ctx.exec(`doctor ${r.role}`, process.execPath, [P.kageJs, "--json", "doctor"], {
          cwd: ROOT,
          env: { ...env, KAGE_RPC_URL: rpc, KAGE_SETTLEMENT_ADDRESS: settlement, KAGE_KEYS_FILE: keysFile, KAGE_PRIVATE_KEY: pk, PQ_MODE: "real", NO_COLOR: "1" },
          quiet: true,
          timeoutMs: 90_000,
        });
        let checks: Array<{ name: string; ok: boolean; detail?: string; fix?: string }> = [];
        try {
          checks = (JSON.parse(doc.stdout) as { checks: typeof checks }).checks ?? [];
        } catch {
          /* below */
        }
        const failed = checks.filter((x) => !x.ok);
        allOk &&= ctx.check(`9.1 kage doctor · ${r.role}: ${checks.length - failed.length}/${checks.length} (RPC, chain 9800, PQ key registered, EVM window, contract)`, checks.length > 0 && failed.length === 0, failed.map((f) => `${f.name}: ${f.fix ?? f.detail}`).join("; ") || tail(doc.output, 5));
        if (pk) {
          const bal = await pub.getBalance({ address: privateKeyToAccount(pk).address });
          allOk &&= ctx.check(`9.1 ${r.role} balance ≥ ${r.min} QOR (${Number(formatEther(bal)).toFixed(2)})`, bal >= BigInt(r.min) * 10n ** 18n, `fund ${privateKeyToAccount(pk).address} from the Diana faucet`);
        } else if (r.role !== "agent") {
          allOk &&= ctx.check(`9.1 ${r.role}: ${r.pk} is set`, false, `set ${r.pk} in .env`);
        }
      }
      if (!allOk) {
        ctx.note("Stage 9 stopped after 9.1: fix the ✗ items above, then npm run test:all -- --from 9 --diana --yes");
        return;
      }

      // 9.2 one real ML-DSA-87 signature through the precompile. A Foundry fork cannot
      // do this (QoreChain's precompiles are native to the node; on a fork 0x…0a01 is an
      // empty account), so these are real eth_calls on Diana.
      const gen = await ctx.exec("pq fixture", process.execPath, [P.tsx, resolve(ROOT, "scripts/gen-pq-fixture.ts")], { cwd: ROOT, env: { PQ_MODE: "real" } });
      await ctx.test("9.2 real ML-DSA-87 signature from the SDK: accepted by the pqcVerify precompile and by the deployed QorePqVerifier; a tampered one rejected", async () => {
        if (gen.code !== 0) throw new Error(tail(gen.output, 5));
        const fx = readJson<{ publicKey: Hex; digest: Hex; signature: Hex }>(resolve(P.contracts, "test/fixtures/pq-real.json"));
        const bad = (fx.signature.slice(0, 202) + (fx.signature[202] === "0" ? "1" : "0") + fx.signature.slice(203)) as Hex;
        const PRE = "0x0000000000000000000000000000000000000a01";
        const pre = async (sig: Hex) => (await ctx.exec("cast", "cast", ["call", PRE, "pqcVerify(bytes,bytes,bytes)(bool)", fx.publicKey, sig, fx.digest, "--rpc-url", rpc], { quiet: true })).stdout.trim();
        const verifier = (dep as unknown as { verifier: Address }).verifier;
        const via = async (sig: Hex) => (await ctx.exec("cast", "cast", ["call", verifier, "verify(bytes,bytes32,bytes)(bool)", fx.publicKey, fx.digest, sig, "--rpc-url", rpc], { quiet: true })).stdout.trim();
        const r = { pre: await pre(fx.signature), preBad: await pre(bad), via: await via(fx.signature), viaBad: await via(bad) };
        if (r.pre !== "true" || r.via !== "true" || r.preBad !== "false" || r.viaBad !== "false") throw new Error(JSON.stringify(r));
        return `precompile ${PRE}: true / tampered false · QorePqVerifier ${verifier}: true / tampered false`;
      });

      // 9.3 services with PQ_MODE=real
      const svcEnv = { ...env, PQ_MODE: "real", DEMO_MODE: "1", KAGE_RPC_URL: rpc, KAGE_SETTLEMENT_ADDRESS: settlement };
      const dataRoot = resolve(ROOT, "data/diana");
      for (const [name, port] of [["operator", 8787], ["watchtower", 8788]] as const) {
        daemons.push(startDaemon(name, process.execPath, [P.tsx, "src/index.ts"], { cwd: resolve(ROOT, name), env: { ...svcEnv, PORT: String(port), DATA_DIR: resolve(dataRoot, name) }, logFile: resolve(ctx.dir, "logs", `${name}.log`) }));
      }
      const py = resolve(ROOT, "agent/.venv/bin/python");
      daemons.push(startDaemon("agent", existsSync(py) ? py : "python3", ["-m", "kage_agent"], { cwd: P.agent, env: { ...svcEnv, PORT: "8789", OPERATOR_URL: "http://127.0.0.1:8787", OPERATOR_API_TOKEN: env.API_TOKEN ?? "", KAGE_CLI: P.kageJs }, logFile: resolve(ctx.dir, "logs", "agent.log") }));
      for (const d of daemons) ctx.artefact(d.logFile);
      const healthy = await ctx.test("9.3 operator, watchtower and agent healthy on Diana (PQ_MODE=real, DEMO_MODE=1)", async () => {
        await Promise.all([8787, 8788, 8789].map((p) => waitHealth(`http://127.0.0.1:${p}/health`, 120_000)));
      });
      if (!healthy) return;

      const since = Date.now();
      const demoEnv = { ...env, OPERATOR_URL: "http://127.0.0.1:8787", WATCHTOWER_URL: "http://127.0.0.1:8788", AGENT_URL: "http://127.0.0.1:8789" };
      const record = (prefix: string, log: RunLog) => {
        for (const t of log.txs) ctx.tx({ label: `${prefix} · ${t.label}`, hash: t.hash, url: t.url } as TxRef);
      };

      // 9.4 honest
      const t0 = Date.now();
      const honest = await runDemo(ctx, demoEnv, "demo-honest", 13 * 60_000);
      const h = newRunLog("diana", "honest", since);
      ctx.metric("Diana honest run duration", `${((Date.now() - t0) / 1000).toFixed(0)} s (budget 13 min)`);
      ctx.check("9.4 demo:honest on Diana ends with 7/7 verified (< 13 min)", honest.code === 0 && Boolean(h?.log.ok) && /7\/7 verified/.test(honest.output), h?.log.error ?? tail(honest.output, 10));
      if (h) {
        ctx.artefact(h.file);
        record("honest", h.log);
      }

      // 9.5 attack
      const attack = await runDemo(ctx, demoEnv, "demo-attack", 10 * 60_000);
      const a = newRunLog("diana", "attack", since);
      const caught = Number(a?.log.facts.caughtAfterSeconds);
      ctx.metric("Diana: challenge confirmed after submission", Number.isFinite(caught) ? `${caught} s (budget 30 s)` : "n/a");
      ctx.check(`9.5 demo:attack on Diana: batch rejected, operator slashed, challenge < 30 s (${Number.isFinite(caught) ? `${caught} s` : "n/a"})`, attack.code === 0 && Boolean(a?.log.ok) && caught < 30, a?.log.error ?? tail(attack.output, 10));
      if (a) {
        ctx.artefact(a.file);
        record("attack", a.log);
      }

      // 9.6 re-bond, adversarial checks
      await fetch("http://127.0.0.1:8787/v1/demo/rebond", { method: "POST", headers: { authorization: `Bearer ${env.API_TOKEN ?? ""}`, "content-type": "application/json" }, body: "{}" }).catch(() => undefined);
      const attacks = await runDemo(ctx, demoEnv, "attacks", 15 * 60_000);
      const at = newRunLog("diana", "attacks", since);
      const outcomes = (at?.log.facts.outcomes ?? []) as Array<{ attack: string; ok: boolean; result: string }>;
      for (const o of outcomes) ctx.check(`9.6 attack on Diana: ${o.attack}`, o.ok, o.result);
      ctx.check(`9.6 demo:attacks on Diana: ${outcomes.filter((o) => o.ok).length}/${outcomes.length} stopped`, attacks.code === 0 && outcomes.length > 0 && outcomes.every((o) => o.ok), at?.log.error ?? tail(attacks.output, 10));
      if (at) {
        ctx.artefact(at.file);
        record("attacks", at.log);
      }

      // 9.7 verify the honest receipt from a fresh clone
      await ctx.test("9.7 kage verify the honest receipt from a fresh clone (git clone, npm ci, build SDK)", async () => {
        const taskRef = h?.log.facts.taskRef as string | undefined;
        const receiptsDir = env.RECEIPTS_DIR ?? resolve(dataRoot, "operator", "receipts");
        const receipt = [resolve(receiptsDir, `${taskRef}.json`), resolve(dataRoot, "receipts", `${taskRef}.json`)].find(existsSync);
        if (!taskRef || !receipt) throw new Error(`no receipt for ${taskRef} in ${receiptsDir}`);
        const tmp = mkdtempSync(resolve(tmpdir(), "kage-clone-"));
        try {
          const steps: Array<[string, string, string[], string]> = [
            ["git clone", "git", ["clone", "--depth", "1", ROOT, tmp], tmpdir()],
            ["npm ci", "npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], tmp],
            ["build sdk", "npm", ["run", "build", "-w", "@kage/sdk"], tmp],
          ];
          for (const [label, cmd, args, cwd] of steps) {
            const r = await ctx.exec(label, cmd, args, { cwd, timeoutMs: 600_000, quiet: true });
            if (r.code !== 0) throw new Error(`${label}: ${tail(r.output, 8)}`);
          }
          const v = await ctx.exec("kage verify", process.execPath, [resolve(tmp, "packages/kage-sdk/dist/cli/index.js"), "verify", receipt, "--rpc", rpc, "--address", settlement], { cwd: tmp, env: { NO_COLOR: "1", PQ_MODE: "real" } });
          if (v.code !== 0 || !/7\/7 verified/.test(v.output)) throw new Error(tail(v.output, 12));
          return "7/7 from a clean checkout of the committed tree";
        } finally {
          rmSync(tmp, { recursive: true, force: true });
        }
      });

      // 9.8 tx hashes in DEPLOYMENTS.md and the README
      const deployments = readFileSync(resolve(ROOT, "DEPLOYMENTS.md"), "utf8");
      const missing = ctx.result.txs.filter((t) => !deployments.includes(t.hash));
      ctx.check(`9.8 every Diana tx (${ctx.result.txs.length}) is in DEPLOYMENTS.md with an explorer link`, ctx.result.txs.length > 0 && missing.length === 0, `missing: ${missing.map((m) => m.label).join(", ")}`);
      let deployTx: string | undefined;
      const bcast = resolve(ROOT, "contracts/broadcast/Deploy.s.sol/9800/run-latest.json");
      if (existsSync(bcast)) deployTx = (readJson<{ transactions: Array<{ contractName?: string; hash: string }> }>(bcast).transactions.find((t) => t.contractName === "KageSettlement")?.hash);
      const n = updateReadme({ deploy: deployTx, honest: h?.log, attack: a?.log });
      ctx.check(`9.8 README "Live on Diana" table and requirement map filled (${n} tx links)`, n >= 6, "fewer than 6 Diana tx links written");

      // 9.9 live dashboard against Diana, screenshots for the README
      const shots = await ctx.exec("screenshots", process.execPath, [P.tsx, resolve(ROOT, "scripts/screenshots.ts")], { cwd: ROOT, env: { ...env, KAGE_SETTLEMENT_ADDRESS: settlement }, timeoutMs: 600_000 });
      ctx.soft("9.9 live dashboard against Diana: README screenshots in docs/screenshots/", shots.code === 0, tail(shots.output, 10));
    } finally {
      for (const d of daemons) await killTree(d.pid, 5000);
    }
  },
};
