/** Stage 8: privacy and security checks over everything stages 5–7 produced. */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Hex } from "viem";
import { encodeBatchAad, generateKeys, KageSealError, openEnvelope, setPqMode } from "@kage/sdk";
import { ARTEFACTS, ROOT, type Stage } from "../lib/stage.js";
import { agentPython, ensureDir, tail, which } from "../lib/tools.js";
import { knownSecrets, listFiles, scanForKnownSecrets } from "../../tests/security/secrets.js";
import { LOG_DIR, RECEIPTS_DIR } from "../local-stack.js";
import { RUNS_DIR } from "./local.js";

/** Sentences of the demo tasks (cli/src/demo-honest.ts, demo-attack.ts). */
const TASK_TEXT = [/Supplier A 180/i, /fast-track fee/i, /Pay Supplier A 40 for the sample order/i];
const RECEIPT_KEYS = new Set(["version", "taskRef", "mandateId", "batchNo", "leafHashes", "proofs", "txHashes", "checks"]);

/** Service logs and run logs: the service logs of the stack and its saved copies, cli/runs JSON. */
function logFiles(): string[] {
  const files = [...listFiles(LOG_DIR)];
  for (const st of ["stage-5", "stage-6", "stage-7"]) files.push(...listFiles(resolve(ARTEFACTS, st, "logs")));
  if (existsSync(RUNS_DIR)) files.push(...readdirSync(RUNS_DIR).filter((f) => f.endsWith(".json")).map((f) => resolve(RUNS_DIR, f)));
  return files.filter((f) => existsSync(f) && statSync(f).isFile());
}

export const stage8: Stage = {
  id: 8,
  name: "Privacy and security",
  gate: true,
  timeoutMs: 2 * 60_000 + 60_000,
  async run(ctx) {
    const dir = ensureDir(ctx.dir);
    const logs = logFiles();
    ctx.metric("files searched (service logs + run logs)", logs.length);

    // No task text in logs.
    const hits: string[] = [];
    for (const f of logs) {
      const text = readFileSync(f, "utf8");
      for (const re of TASK_TEXT) if (re.test(text)) hits.push(`${f.slice(ROOT.length + 1)} contains "${re.source}"`);
    }
    ctx.check(`No demo task text in ${logs.length} service / run logs ("Supplier A 180", "fast-track fee")`, logs.length > 0 && hits.length === 0, logs.length === 0 ? "no logs found: run stages 5–7 first" : hits.slice(0, 5).join("; "));

    // No secrets in logs, run logs, receipts or reports.
    const receipts = listFiles(RECEIPTS_DIR).concat(listFiles(resolve(ARTEFACTS, "stage-5", "receipts"))).filter((f) => f.endsWith(".json"));
    const reports = ["test-report.md", "test-report.json"].map((f) => resolve(ROOT, f)).filter(existsSync);
    const secrets = knownSecrets();
    const leaks = scanForKnownSecrets([...logs, ...receipts, ...reports], secrets);
    ctx.check(`No private keys or API tokens in logs, cli/runs, receipts or reports (${secrets.length} secret values compared, none printed)`, leaks.length === 0, leaks.slice(0, 5).map((l) => `${l.file}: ${l.kind}`).join("; "));

    // Receipts are shareable: hashes and tx references only.
    const bad: string[] = [];
    for (const f of receipts) {
      const r = JSON.parse(readFileSync(f, "utf8")) as Record<string, unknown>;
      for (const k of Object.keys(r)) if (!RECEIPT_KEYS.has(k)) bad.push(`${f.split("/").pop()}: unexpected field ${k}`);
      const text = JSON.stringify(r);
      if (TASK_TEXT.some((re) => re.test(text))) bad.push(`${f.split("/").pop()}: task text`);
      // Values are 32-byte hashes, integers or check labels; no 20-byte addresses, no amounts.
      for (const m of text.matchAll(/"0x([0-9a-fA-F]+)"/g)) if (m[1]!.length !== 64) bad.push(`${f.split("/").pop()}: non-hash hex value (${m[1]!.length / 2} bytes)`);
      if (/"(amount|recipient|text|spentAfter)"/.test(text)) bad.push(`${f.split("/").pop()}: amount/recipient/text field`);
    }
    ctx.check(`Receipts are shareable: ${receipts.length} receipt(s) hold hashes and tx references only`, receipts.length > 0 && bad.length === 0, receipts.length === 0 ? "no receipts found: run stage 5 first" : [...new Set(bad)].slice(0, 5).join("; "));

    // Non-member can't read a stage 5 batch.
    await ctx.test("Non-member can't read: opening a stage 5 batch ciphertext with a fresh ML-KEM key fails with KageSealError", async () => {
      const f = resolve(ARTEFACTS, "stage-5", "batch-1-ciphertext.json");
      if (!existsSync(f)) throw new Error("no saved stage 5 ciphertext (run stage 5)");
      const { batchNo, prevHeaderHash, ciphertext } = JSON.parse(readFileSync(f, "utf8")) as { batchNo: string; prevHeaderHash: Hex; ciphertext: Hex };
      setPqMode("mock");
      const stranger = await generateKeys();
      try {
        await openEnvelope(Buffer.from(ciphertext.slice(2), "hex"), stranger.kem.secretKey, encodeBatchAad(BigInt(batchNo), prevHeaderHash));
      } catch (err) {
        if (err instanceof KageSealError) return `${(ciphertext.length - 2) / 2}-byte ciphertext · ${err.message.slice(0, 80)}`;
        throw new Error(`failed with ${err instanceof Error ? err.constructor.name : typeof err}, not KageSealError`);
      }
      throw new Error("a non-member opened the batch");
    });

    // Dependency audit (reported; fails only on high/critical advisories that have a fix).
    const audit = await ctx.exec("npm audit", "npm", ["audit", "--omit=dev", "--json"], { cwd: ROOT, quiet: true, timeoutMs: 90_000 });
    try {
      const j = JSON.parse(audit.stdout) as { vulnerabilities?: Record<string, { severity: string; fixAvailable: unknown; via: unknown[] }>; metadata?: { vulnerabilities: Record<string, number> } };
      writeFileSync(resolve(dir, "npm-audit.json"), audit.stdout);
      ctx.artefact(resolve(dir, "npm-audit.json"));
      const v = Object.entries(j.vulnerabilities ?? {}).filter(([, x]) => x.severity === "high" || x.severity === "critical");
      ctx.metric("npm audit --omit=dev", JSON.stringify(j.metadata?.vulnerabilities ?? {}));
      for (const [name, x] of v) ctx.note(`npm audit: ${x.severity} in ${name} (fix ${x.fixAvailable ? "available" : "not available"})`);
      const fixable = v.filter(([, x]) => x.fixAvailable);
      ctx.check(`npm audit --omit=dev: no high/critical advisory with a fix available (${v.length} high/critical total)`, fixable.length === 0, fixable.map(([n]) => n).join(", "));
    } catch {
      ctx.skip("npm audit --omit=dev", `could not read the audit (offline?): ${tail(audit.output, 3)}`);
    }

    const pipx = which("pipx");
    if (!pipx) {
      ctx.skip("pip-audit (agent)", "pipx not installed; install pipx or run `pip install pip-audit` in agent/.venv");
    } else {
      const freeze = await ctx.exec("pip freeze", agentPython(), ["-m", "pip", "freeze", "--exclude-editable"], { cwd: resolve(ROOT, "agent"), quiet: true });
      const req = resolve(dir, "agent-requirements.txt");
      writeFileSync(req, freeze.stdout);
      const pa = await ctx.exec("pip-audit", pipx, ["run", "pip-audit", "-r", req, "--format", "json", "--progress-spinner", "off"], { cwd: dir, quiet: true, timeoutMs: 180_000 });
      try {
        const j = JSON.parse(pa.stdout) as { dependencies: Array<{ name: string; version: string; vulns: Array<{ id: string; fix_versions: string[] }> }> };
        writeFileSync(resolve(dir, "pip-audit.json"), pa.stdout);
        ctx.artefact(resolve(dir, "pip-audit.json"));
        const vulns = j.dependencies.flatMap((d) => d.vulns.map((x) => ({ ...x, pkg: `${d.name} ${d.version}` })));
        for (const x of vulns) ctx.note(`pip-audit: ${x.id} in ${x.pkg} (fix: ${x.fix_versions.join(", ") || "none"})`);
        ctx.metric("pip-audit (agent)", `${vulns.length} advisories in ${j.dependencies.length} packages`);
        ctx.soft(`pip-audit (agent): ${vulns.length} advisories`, true);
      } catch {
        ctx.skip("pip-audit (agent)", `could not run pip-audit (offline?): ${tail(pa.output, 3)}`);
      }
    }
  },
};
