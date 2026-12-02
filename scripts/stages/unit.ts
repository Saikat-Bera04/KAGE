/**
 * Stages 0–4: environment, spec parity, contracts, SDK + CLI, services at unit level.
 */
import { spawn, execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { keccak256, toBytes, type Hex } from "viem";
import { parseForgeText, parseJunit, parseVitestJson } from "../lib/parsers.js";
import { stripAnsi } from "../lib/proc.js";
import { ROOT, type Stage, type StageCtx } from "../lib/stage.js";
import { agentPython, atLeast, ensureDir, P, readJson, ROLE_KEYS, tail, versionOf, which } from "../lib/tools.js";
import { scanTracked } from "../../tests/security/secrets.js";

// ─── Stage 0 · Environment ───────────────────────────────────────────────────

function parseEnvNames(path: string): Map<string, string> {
  const out = new Map<string, string>();
  if (!existsSync(path)) return out;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (m) out.set(m[1]!, m[2]!.trim().replace(/^["']|["']$/g, ""));
  }
  return out;
}

export const stage0: Stage = {
  id: 0,
  name: "Environment",
  gate: true,
  timeoutMs: 2 * 60_000,
  async run(ctx) {
    const node = process.versions.node;
    ctx.check(`Node ≥ 20 (${node})`, atLeast(node, "20"), "install Node 20 or newer");
    const npm = versionOf("npm", ["-v"]) ?? "missing";
    ctx.check(`npm ≥ 10 (${npm})`, atLeast(npm, "10"), "npm install -g npm@10");
    const py = agentPython();
    const pyv = versionOf(py, ["--version"]) ?? "missing";
    ctx.check(`Python ≥ 3.11 (${pyv}, ${py.startsWith(ROOT) ? "agent/.venv" : py})`, pyv !== "missing" && atLeast(pyv.replace("Python ", ""), "3.11"), "install Python 3.11+");
    for (const tool of ["forge", "anvil", "cast"]) {
      const v = versionOf(tool);
      ctx.check(`Foundry: ${tool}${v ? ` (${v.slice(0, 40)})` : ""}`, Boolean(v), "curl -L https://foundry.paradigm.xyz | bash && foundryup");
    }

    // Playwright's Chromium: actually launch it (the headless shell is a separate download).
    // Fallback: the system Google Chrome (channel "chrome"), used for stages 6 and 9.
    const launch = (opts: string) =>
      ctx.exec("playwright", process.execPath, ["-e", `require('@playwright/test').chromium.launch(${opts}).then((b) => b.close()).then(() => console.log('launched'))`], { cwd: P.frontend, quiet: true, timeoutMs: 60_000 });
    const pw = await launch("");
    if (pw.code === 0 && pw.stdout.includes("launched")) {
      ctx.check("Playwright Chromium installed (launches headless)", true);
    } else {
      const chrome = await launch("{ channel: 'chrome' }");
      if (chrome.code === 0 && chrome.stdout.includes("launched")) {
        process.env.PW_CHANNEL = "chrome";
        ctx.check("Playwright browser: bundled Chromium missing, using the system Google Chrome (PW_CHANNEL=chrome)", true);
        ctx.note("Playwright's bundled Chromium is not installed; stage 6 runs on the system Google Chrome. Install it with: cd frontend && npx playwright install chromium");
      } else {
        ctx.check("Playwright Chromium installed (launches headless)", false, `cd frontend && npx playwright install chromium\n${tail(pw.output, 3)}`);
      }
    }

    // npm ci at the root
    const ls = await ctx.exec("npm", "npm", ["ls", "--depth=0", "--workspaces", "--include-workspace-root"], { cwd: ROOT, quiet: true, timeoutMs: 60_000 });
    ctx.check("npm ci has run at the root (npm ls is clean)", existsSync(resolve(ROOT, "node_modules/.package-lock.json")) && ls.code === 0, `npm ci${ls.code !== 0 ? `\n${tail(ls.output, 8)}` : ""}`);

    // pip install -e agent[dev]
    const imp = await ctx.exec("python", py, ["-c", "import kage_agent, pytest, mypy, ruff, httpx, respx, pydantic; print('ok')"], { cwd: P.agent, quiet: true });
    ctx.check("pip install -e agent[dev] has run (kage_agent, pytest, mypy, ruff, respx importable)", imp.code === 0, `cd agent && python3 -m venv .venv && .venv/bin/pip install -e ".[dev]"\n${tail(imp.output, 3)}`);

    // kage CLI built and linked
    const built = existsSync(P.kageJs) ? versionOf(process.execPath, [P.kageJs, "--version"]) : null;
    ctx.check(`kage CLI is built (${built ?? "missing"})`, Boolean(built), "npm run build -w @kage/sdk");
    const linked = which("kage");
    if (linked) {
      const v = versionOf("kage", ["--version"]);
      ctx.check(`kage --version works on PATH (${v})`, v === built, `${linked} is a different build: cd packages/kage-sdk && npm link`);
    } else if (ctx.flags.ci) {
      ctx.skip("kage on PATH", "CI uses packages/kage-sdk/dist/cli/index.js directly");
    } else {
      ctx.check("kage --version works on PATH", false, "cd packages/kage-sdk && npm link");
    }

    // Role keys and .env: needed for Diana (stage 9) only.
    const needDiana = ctx.flags.diana;
    const missingKeys = ROLE_KEYS.filter((r) => !existsSync(resolve(ROOT, ".keys", `${r}.json`)));
    const keyFix = missingKeys.map((r) => `kage keygen --out .keys/${r}.json`).join(" && ");
    if (missingKeys.length === 0) ctx.check("Role key files in .keys/ (deployer, operator, watchtower, agent, user)", true);
    else if (needDiana) ctx.check(`Role key files in .keys/: missing ${missingKeys.join(", ")}`, false, keyFix);
    else ctx.skip(`Role key files in .keys/: missing ${missingKeys.join(", ")}`, `only stage 9 needs them · ${keyFix}`);

    const example = parseEnvNames(resolve(ROOT, ".env.example"));
    const dot = parseEnvNames(resolve(ROOT, ".env"));
    if (!existsSync(resolve(ROOT, ".env"))) {
      if (needDiana) ctx.check(".env exists", false, "cp .env.example .env and fill it in");
      else ctx.skip(".env exists", "only stage 9 needs it · cp .env.example .env");
    } else {
      const missing = [...example.keys()].filter((k) => !dot.has(k));
      const empty = [...example.keys()].filter((k) => dot.has(k) && dot.get(k) === "");
      if (missing.length && !needDiana) ctx.skip(`.env has every variable in .env.example (missing ${missing.join(", ")})`, "only stage 9 needs them");
      else ctx.check(".env has every variable in .env.example", missing.length === 0, `add to .env: ${missing.join(", ")}`);
      if (empty.length) ctx.note(`.env variables with empty values (values not printed): ${empty.join(", ")}`);
    }

    // Secrets gate
    const findings = scanTracked();
    ctx.check(
      "Secrets gate: no tracked .env or .keys/, no 64-hex strings outside spec/vectors and test fixtures, no PEM headers",
      findings.length === 0,
      findings.slice(0, 10).map((f) => `${f.file}${f.line ? `:${f.line}` : ""} (${f.kind})`).join("; "),
    );
    for (const f of findings.slice(0, 20)) ctx.add({ name: `secret finding: ${f.kind}`, status: "failed", message: "remove it from git (git rm --cached) and rotate it", location: `${f.file}${f.line ? `:${f.line}` : ""}` });
  },
};

// ─── Stage 1 · Spec parity ───────────────────────────────────────────────────

interface LeafVectors {
  mandateId: Hex;
  leaf1StructHash: Hex;
  leaf1Digest: Hex;
  leaf1Hash: Hex;
  leaf2StructHash: Hex;
  leaf2Digest: Hex;
}

export const stage1: Stage = {
  id: 1,
  name: "Spec parity",
  gate: true,
  timeoutMs: 3 * 60_000,
  async run(ctx) {
    // 1. Vectors regenerate identically and are committed.
    const gen = await ctx.exec("forge", "forge", ["script", "script/GenVectors.s.sol"], { cwd: P.contracts, timeoutMs: 120_000 });
    ctx.check("forge script GenVectors.s.sol runs", gen.code === 0, tail(gen.output));
    const diff = await ctx.exec("git", "git", ["diff", "--exit-code", "--stat", "--", "spec/vectors"], { cwd: ROOT });
    const untracked = execFileSync("git", ["ls-files", "--others", "--exclude-standard", "--", "spec/vectors"], { cwd: ROOT, encoding: "utf8" }).trim();
    ctx.check(
      "spec/vectors are committed and regenerate identically (git diff --exit-code spec/vectors)",
      diff.code === 0 && untracked === "",
      untracked ? `not committed: ${untracked}` : tail(diff.output, 10),
    );

    // 2. Contract matches the vectors.
    const enc = await ctx.exec("forge", "forge", ["test", "--match-contract", "Encoding", "-vv"], { cwd: P.contracts, timeoutMs: 120_000 });
    const encTests = parseForgeText(enc.output);
    ctx.addMany(encTests.map((t) => ({ ...t, name: `contract vectors: ${t.name}` })));
    const contractOk = enc.code === 0 && encTests.length > 0 && encTests.every((t) => t.status !== "failed");
    ctx.check("2. contract matches spec/vectors (forge test --match-contract Encoding)", contractOk, tail(enc.output, 15));

    // 3. SDK matches the vectors.
    const json = resolve(ensureDir(ctx.dir), "sdk-vectors.json");
    const sdk = await ctx.exec("vitest", process.execPath, [P.vitest, "run", "vectors", "--reporter=default", "--reporter=json", `--outputFile.json=${json}`], { cwd: P.sdk, timeoutMs: 120_000 });
    const sdkTests = parseVitestJson(json, "sdk vectors: ");
    ctx.addMany(sdkTests);
    const sdkOk = sdk.code === 0 && sdkTests.length > 0 && sdkTests.every((t) => t.status !== "failed");
    ctx.check("3. SDK matches spec/vectors (vitest vectors)", sdkOk, tail(sdk.output, 15));

    // 4. CLI (what the Python agent calls) matches the vectors, PQ_MODE=mock.
    const lv = readJson<LeafVectors>(resolve(ROOT, "spec/vectors/leaves.json"));
    const mv = readJson<{ recipients: Hex[] }>(resolve(ROOT, "spec/vectors/mandate.json"));
    const dv = readJson<{ chainId: number; settlement: Hex }>(resolve(ROOT, "spec/vectors/domain.json"));
    const keyFile = await mockAgentKeyFile(ctx);
    const inputs = [
      {
        name: "leaf 1",
        input: { mandateId: lv.mandateId, recipient: mv.recipients[0], amount: "180000000", taskRef: keccak256(toBytes("task-1")), next: { seq: "1", prevLeafHash: `0x${"0".repeat(64)}`, spentAfter: "0" } },
        structHash: lv.leaf1StructHash,
        digest: lv.leaf1Digest,
      },
      {
        name: "leaf 2",
        input: { mandateId: lv.mandateId, recipient: mv.recipients[1], amount: "220000000", taskRef: keccak256(toBytes("task-2")), next: { seq: "2", prevLeafHash: lv.leaf1Hash, spentAfter: "180000000" } },
        structHash: lv.leaf2StructHash,
        digest: lv.leaf2Digest,
      },
    ];
    let cliOk = true;
    for (const v of inputs) {
      const r = await ctx.exec("kage", process.execPath, [P.kageJs, "leaf", "sign", "--keys", keyFile, "--address", dv.settlement, "--chain-id", String(dv.chainId)], {
        cwd: ROOT,
        env: { PQ_MODE: "mock" },
        input: JSON.stringify(v.input),
        quiet: true,
      });
      let out: { structHash?: string; digest?: string; leaf?: { seq: string } } = {};
      try {
        out = JSON.parse(r.stdout) as typeof out;
      } catch {
        /* reported below */
      }
      const ok = r.code === 0 && out.structHash === v.structHash && out.digest === v.digest;
      cliOk &&= ok;
      ctx.check(
        `4. kage leaf sign (${v.name}) returns the vector's leafStructHash and digest`,
        ok,
        r.code !== 0 ? tail(r.output, 5) : `structHash ${out.structHash} vs ${v.structHash}; digest ${out.digest} vs ${v.digest}`,
      );
    }

    if (!contractOk && sdkOk) ctx.note("Verdict: the SDK matches spec/vectors and the contract does not → the CONTRACT is wrong.");
    else if (contractOk && !sdkOk) ctx.note("Verdict: the contract matches spec/vectors and the SDK does not → the SDK is wrong.");
    else if (!contractOk && !sdkOk) ctx.note("Verdict: neither the contract nor the SDK matches spec/vectors → check the vectors and both encoders.");
    else if (!cliOk) ctx.note("Verdict: SDK and contract agree; the kage CLI path disagrees → the CLI is wrong.");
    else ctx.note("SDK = contract = CLI: all three hash and sign the spec vectors identically.");
  },
};

/** A PQ_MODE=mock agent key file (the local stack's, or a fresh one in the stage dir). */
async function mockAgentKeyFile(ctx: StageCtx): Promise<string> {
  const local = resolve(ROOT, ".keys/local/agent.json");
  if (existsSync(local)) return local;
  const out = resolve(ensureDir(ctx.dir), "mock-agent.json");
  if (!existsSync(out)) {
    await ctx.exec("kage", process.execPath, [P.kageJs, "keygen", "--out", out, "--quiet"], { env: { PQ_MODE: "mock" }, quiet: true });
  }
  return out;
}

// ─── Stage 2 · Contracts ─────────────────────────────────────────────────────

const SIZE_LIMIT = 24_576;
const COVERAGE_FILES = ["KageSettlement.sol", "MandateLib.sol", "MerkleLib.sol", "KageEncoding.sol"];

export const stage2: Stage = {
  id: 2,
  name: "Contracts",
  gate: true,
  timeoutMs: 6 * 60_000,
  async run(ctx) {
    const sizes = await ctx.exec("forge", "forge", ["build", "--sizes"], { cwd: P.contracts, timeoutMs: 180_000 });
    const row = stripAnsi(sizes.output).split("\n").find((l) => /\|\s*KageSettlement\s*\|/.test(l));
    const runtime = row ? Number(row.split("|")[2]!.replace(/[^\d]/g, "")) : NaN;
    ctx.metric("KageSettlement runtime size", `${runtime.toLocaleString("en")} B (limit ${SIZE_LIMIT.toLocaleString("en")})`);
    ctx.check(`KageSettlement runtime ≤ 24,576 bytes (${runtime.toLocaleString("en")} B)`, sizes.code === 0 && runtime <= SIZE_LIMIT, sizes.code !== 0 ? tail(sizes.output) : undefined);

    const fuzzRuns = ctx.flags.ci ? "256" : "1000";
    const t = await ctx.exec("forge", "forge", ["test", "-vvv"], { cwd: P.contracts, env: { FOUNDRY_FUZZ_RUNS: fuzzRuns }, timeoutMs: 240_000, quiet: true, logFile: resolve(ctx.dir, "forge-test.log") });
    ctx.artefact(resolve(ctx.dir, "forge-test.log"));
    const tests = parseForgeText(t.output);
    ctx.addMany(tests, { echoPassed: true });
    ctx.metric("fuzz runs per property", fuzzRuns);
    ctx.check(`forge test -vvv (Settlement, Violations, Attacks, Fuzz, Gas; ${tests.filter((x) => x.status === "passed").length} passed)`, t.code === 0 && tests.length > 0, tail(t.output, 30));

    const cov = await ctx.exec("forge", "forge", ["coverage", "--report", "summary", "--ir-minimum", "--no-match-coverage", "(test|script)/"], {
      cwd: P.contracts,
      env: { FOUNDRY_FUZZ_RUNS: "64" },
      timeoutMs: 300_000,
      quiet: true,
      logFile: resolve(ctx.dir, "forge-coverage.log"),
    });
    ctx.artefact(resolve(ctx.dir, "forge-coverage.log"));
    for (const f of COVERAGE_FILES) {
      const line = stripAnsi(cov.output).split("\n").find((l) => l.includes(`src/${f}`) || l.includes(`/${f} `));
      const pct = line ? Number(line.split("|")[2]?.match(/([\d.]+)%/)?.[1] ?? NaN) : NaN;
      ctx.metric(`line coverage ${f}`, Number.isFinite(pct) ? `${pct}%` : "n/a");
      ctx.check(`forge coverage: ${f} ≥ 90% lines (${Number.isFinite(pct) ? `${pct}%` : "not found"})`, cov.code === 0 && pct >= 90, cov.code !== 0 ? tail(cov.output) : undefined);
    }

    // Gas: per-scenario numbers from test/Gas.t.sol, per-function stats from --gas-report.
    const gas = await ctx.exec("forge", "forge", ["test", "--gas-report", "--match-contract", "GasTest", "-vv"], { cwd: P.contracts, timeoutMs: 180_000, quiet: true, logFile: resolve(ctx.dir, "forge-gas.log") });
    ctx.artefact(resolve(ctx.dir, "forge-gas.log"));
    const lines = stripAnsi(gas.output).split("\n");
    let over = false;
    for (const l of lines) {
      const m = l.match(/GAS (.+?):\s+(\d+)/);
      if (!m) continue;
      const g = Number(m[2]);
      ctx.metric(`gas · ${m[1]}`, g.toLocaleString("en"));
      if (g > 15_000_000) over = true;
    }
    for (const fn of ["registerMandate", "submitBatch", "challengeViolation", "finalize", "withdraw"]) {
      const row = lines.find((l) => new RegExp(`^\\|\\s*${fn}\\s*\\|`).test(l.trim()));
      if (!row) continue;
      const [min, avg, median, max] = row.split("|").slice(2, 6).map((x) => x.trim());
      ctx.metric(`gas-report · ${fn} (min / avg / median / max)`, `${min} / ${avg} / ${median} / ${max}`);
      if (Number(max) > 15_000_000) over = true;
    }
    ctx.check("No function above 15 M gas", gas.code === 0 && !over, gas.code !== 0 ? tail(gas.output) : "a function exceeds 15,000,000 gas");
  },
};

// ─── Stage 3 · SDK and CLI ───────────────────────────────────────────────────

const SDK_COVERAGE = ["encoding", "merkle", "checks", "seal", "receipt"];

export const stage3: Stage = {
  id: 3,
  name: "SDK and CLI",
  gate: true,
  timeoutMs: 4 * 60_000,
  async run(ctx) {
    const tc = await ctx.exec("tsc", "npm", ["run", "typecheck", "-w", "@kage/sdk"], { cwd: ROOT, timeoutMs: 120_000 });
    ctx.check("npm run typecheck -w @kage/sdk", tc.code === 0, tail(tc.output));

    const dir = ensureDir(ctx.dir);
    const covDir = resolve(dir, "sdk-coverage");
    rmSync(covDir, { recursive: true, force: true });
    const json = resolve(dir, "sdk-tests.json");
    const t = await ctx.exec("vitest", process.execPath, [
      P.vitest, "run", "--reporter=default", "--reporter=json", `--outputFile.json=${json}`,
      "--coverage.enabled", "--coverage.provider=v8", "--coverage.reporter=json-summary", "--coverage.reporter=text", `--coverage.reportsDirectory=${covDir}`,
      ...SDK_COVERAGE.map((m) => `--coverage.include=src/${m}.ts`),
    ], { cwd: P.sdk, timeoutMs: 180_000, quiet: true, logFile: resolve(dir, "sdk-tests.log") });
    ctx.artefact(resolve(dir, "sdk-tests.log"));
    const tests = parseVitestJson(json, "sdk: ");
    ctx.addMany(tests);
    ctx.check(`npm test -w @kage/sdk (${tests.filter((x) => x.status === "passed").length} passed)`, t.code === 0 && tests.length > 0, tail(t.output, 30));
    const summaryFile = resolve(covDir, "coverage-summary.json");
    const summary = existsSync(summaryFile) ? readJson<Record<string, { lines: { pct: number } }>>(summaryFile) : {};
    for (const m of SDK_COVERAGE) {
      const entry = Object.entries(summary).find(([k]) => k.endsWith(`/src/${m}.ts`));
      const pct = entry?.[1].lines.pct ?? NaN;
      ctx.metric(`line coverage src/${m}.ts`, Number.isFinite(pct) ? `${pct}%` : "n/a");
      ctx.check(`coverage: src/${m}.ts ≥ 90% lines (${Number.isFinite(pct) ? `${pct}%` : "missing"})`, pct >= 90, "add tests for the uncovered lines (see sdk-tests.log)");
    }
    const snap = tests.filter((x) => /renderFrame|intro/i.test(x.name));
    ctx.check(`intro snapshot tests (renderFrame at t = 0, 0.35, 0.7, 1.15): ${snap.length} tests`, snap.length > 0 && snap.every((x) => x.status === "passed"));

    // Browser safety: bundle the core entry for the browser.
    const outFile = resolve(dir, "sdk-browser.js");
    const meta = resolve(dir, "sdk-browser.meta.json");
    const b = await ctx.exec("esbuild", P.esbuild, [resolve(P.sdk, "src/index.ts"), "--bundle", "--platform=browser", "--format=esm", `--outfile=${outFile}`, `--metafile=${meta}`, "--log-level=warning"], { cwd: P.sdk, quiet: true });
    let problems: string[] = [];
    let guarded = 0;
    if (b.code === 0) {
      const m = readJson<{ inputs: Record<string, unknown>; outputs: Record<string, { imports?: Array<{ path: string }> }> }>(meta);
      problems = Object.keys(m.inputs).filter((i) => /^node:|(^|\/)(fs|child_process)(\.js)?$/.test(i));
      for (const o of Object.values(m.outputs)) for (const imp of o.imports ?? []) if (/^node:|^(fs|child_process|path|os|crypto)$/.test(imp.path)) problems.push(`import ${imp.path}`);
      const code = readFileSync(outFile, "utf8").split("\n");
      for (const line of code) {
        if (!line.includes("process.env")) continue;
        // A read guarded on the same statement (typeof process …) is browser-safe.
        if (/typeof process\s*!==?\s*["']undefined["']|typeof process\s*!=\s*["']object["']|typeof process\.env/.test(line)) guarded++;
        else problems.push(`unguarded process.env: ${line.trim().slice(0, 120)}`);
      }
    }
    ctx.check(
      "Browser safety: esbuild --platform=browser of @kage/sdk pulls in no node: modules, fs, child_process or unguarded process.env",
      b.code === 0 && problems.length === 0,
      b.code !== 0 ? tail(b.output) : problems.slice(0, 5).join("; "),
    );
    if (guarded) ctx.note(`Browser bundle: ${guarded} process.env read(s) behind a \`typeof process\` guard (SDK pq.ts PQ_MODE, protobuf BUF_BIGINT_DISABLE) are allowed; they are no-ops in a browser.`);

    // CLI output checks
    const ESC = "\x1b[";
    const plain = async (label: string, args: string[], env: Record<string, string> = {}) => {
      const r = await ctx.exec("kage", process.execPath, [P.kageJs, ...args], { cwd: ROOT, env: { KAGE_RPC_URL: "http://127.0.0.1:9", KAGE_REST_URL: "http://127.0.0.1:9", COLORTERM: "truecolor", ...env }, quiet: true, timeoutMs: 60_000 });
      ctx.check(`${label} has no ANSI escapes (COLORTERM=truecolor set)`, !r.output.includes(ESC), `${(r.output.match(/\x1b\[/g) ?? []).length} escape sequences`);
    };
    await plain("kage --json doctor", ["--json", "doctor"]);
    await plain("kage | cat", []);
    await plain("CI=1 kage", [], { CI: "1" });

    const pty = await ptyRun(["--no-intro"]);
    ctx.check("kage --no-intro in a terminal prints the static logo with no cursor movement codes", pty.ok && !/\x1b\[\d*[ABCDHJK]|\x1b\[\?25l/.test(pty.output) && pty.output.length > 200, pty.ok ? `${pty.output.length} bytes` : pty.error);
    const ciPty = await ptyRun([], { CI: "1" });
    ctx.check("CI=1 kage in a terminal has no ANSI escapes", ciPty.ok && !ciPty.output.includes(ESC), ciPty.ok ? `${(ciPty.output.match(/\x1b\[/g) ?? []).length} escape sequences` : ciPty.error);
    const anim = await ptyRun([]);
    const introMs = anim.hiddenAt !== null && anim.shownAt !== null ? anim.shownAt - anim.hiddenAt : NaN;
    ctx.metric("intro duration in a pty (cursor hidden → shown)", Number.isFinite(introMs) ? `${introMs} ms` : "n/a");
    ctx.check(`kage in a pseudo-terminal: intro animates and finishes in < 1.5 s (${Number.isFinite(introMs) ? `${introMs} ms` : "no intro seen"})`, anim.ok && introMs < 1500, anim.error);
    ctx.check("kage in a pseudo-terminal: output ends with the cursor shown (last cursor code is \\x1b[?25h)", anim.ok && anim.lastVis === "\x1b[?25h", `last cursor code ${JSON.stringify(anim.lastVis)}`);
    const intr = await ptyRun([], {}, { sigintMidIntro: true });
    ctx.check("SIGINT mid-intro still restores the cursor", intr.ok && intr.sigintSent && intr.lastVis === "\x1b[?25h", intr.sigintSent ? `last cursor code ${JSON.stringify(intr.lastVis)}, exit ${intr.code}` : "intro never started");
  },
};

interface PtyResult {
  ok: boolean;
  error?: string;
  output: string;
  code: number | null;
  hiddenAt: number | null;
  shownAt: number | null;
  lastVis: string | undefined;
  sigintSent: boolean;
}

/** Runs `kage args` in a pseudo-terminal (100 × 30) via script(1). */
function ptyRun(args: string[], env: Record<string, string> = {}, opts: { sigintMidIntro?: boolean } = {}): Promise<PtyResult> {
  const inner = `stty cols 100 rows 30 2>/dev/null; exec ${JSON.stringify(process.execPath)} ${JSON.stringify(P.kageJs)} ${args.join(" ")}`;
  const scriptArgs = process.platform === "darwin" ? ["-q", "/dev/null", "sh", "-c", inner] : ["-qc", `sh -c '${inner.replace(/'/g, "'\\''")}'`, "/dev/null"];
  return new Promise((resolvePty) => {
    const t0 = Date.now();
    let output = "";
    let hiddenAt: number | null = null;
    let shownAt: number | null = null;
    let sigintSent = false;
    const childEnv: Record<string, string | undefined> = { ...process.env, KAGE_RPC_URL: "http://127.0.0.1:9", KAGE_REST_URL: "http://127.0.0.1:9", TERM: "xterm-256color", COLORTERM: "truecolor", ...env };
    // The runner itself may be under CI=1; the pty checks set CI only where they mean to.
    if (!("CI" in env)) delete childEnv.CI;
    for (const k of ["NO_COLOR", "FORCE_COLOR"]) if (!(k in env)) delete childEnv[k];
    const child = spawn("script", scriptArgs, { stdio: ["ignore", "pipe", "pipe"], env: childEnv as NodeJS.ProcessEnv });
    const sendSigint = () => {
      try {
        const pids = execFileSync("pgrep", ["-f", `^${process.execPath} ${P.kageJs}`], { encoding: "utf8" }).trim().split("\n").filter(Boolean);
        for (const p of pids) process.kill(Number(p), "SIGINT");
        sigintSent = pids.length > 0;
      } catch {
        /* not found */
      }
    };
    child.stdout.on("data", (d: Buffer) => {
      output += d.toString();
      if (hiddenAt === null && output.includes("\x1b[?25l")) {
        hiddenAt = Date.now() - t0;
        if (opts.sigintMidIntro) setTimeout(sendSigint, 150);
      }
      if (shownAt === null && output.includes("\x1b[?25h")) shownAt = Date.now() - t0;
    });
    child.stderr.on("data", (d: Buffer) => (output += d.toString()));
    const timer = setTimeout(() => child.kill("SIGKILL"), 30_000);
    child.on("error", (e) => resolvePty({ ok: false, error: e.message, output, code: null, hiddenAt, shownAt, lastVis: undefined, sigintSent }));
    child.on("exit", (code) => {
      clearTimeout(timer);
      // Strip script(1)'s own control chars (^D on macOS).
      output = output.replace(/\^D\x08\x08/g, "");
      resolvePty({ ok: true, output, code, hiddenAt, shownAt, lastVis: (output.match(/\x1b\[\?25[hl]/g) ?? []).pop(), sigintSent });
    });
  });
}

// ─── Stage 4 · Services, unit level ──────────────────────────────────────────

export const stage4: Stage = {
  id: 4,
  name: "Services, unit level",
  gate: true,
  timeoutMs: 4 * 60_000,
  async run(ctx) {
    const dir = ensureDir(ctx.dir);
    for (const svc of ["operator", "watchtower"] as const) {
      const tc = await ctx.exec(svc, "npm", ["run", "typecheck"], { cwd: P[svc], timeoutMs: 120_000 });
      ctx.check(`${svc}: npm run typecheck`, tc.code === 0, tail(tc.output));
      const json = resolve(dir, `${svc}-tests.json`);
      const t = await ctx.exec(svc, process.execPath, [P.vitest, "run", "--exclude", "**/e2e.*", "--exclude", "**/node_modules/**", "--reporter=default", "--reporter=json", `--outputFile.json=${json}`], { cwd: P[svc], timeoutMs: 120_000 });
      const tests = parseVitestJson(json, `${svc}: `);
      ctx.addMany(tests);
      ctx.check(`${svc}: unit tests (${tests.filter((x) => x.status === "passed").length} passed; e2e runs in stage 5)`, t.code === 0 && tests.length > 0, tail(t.output, 20));
    }

    const py = agentPython();
    const ruff = await ctx.exec("ruff", py, ["-m", "ruff", "check", "."], { cwd: P.agent });
    ctx.check("agent: ruff check .", ruff.code === 0, tail(ruff.output));
    const mypy = await ctx.exec("mypy", py, ["-m", "mypy", "kage_agent"], { cwd: P.agent, timeoutMs: 120_000 });
    ctx.check("agent: mypy kage_agent (strict)", mypy.code === 0, tail(mypy.output));
    const junit = resolve(dir, "agent-junit.xml");
    const pt = await ctx.exec("pytest", py, ["-m", "pytest", "-q", `--junitxml=${junit}`, "-o", "junit_family=xunit1"], { cwd: P.agent, timeoutMs: 120_000 });
    const pyTests = parseJunit(junit, "agent/");
    ctx.addMany(pyTests.map((x) => ({ ...x, name: `agent: ${x.name}` })));
    ctx.check(`agent: pytest -q (${pyTests.filter((x) => x.status === "passed").length} passed)`, pt.code === 0 && pyTests.length > 0, tail(pt.output, 20));

    const det = await ctx.exec("python", py, [resolve(ROOT, "tests/unit/agent_determinism.py")], { cwd: P.agent, env: { LLM_PROVIDER: "rules" }, quiet: true });
    type Runs = { honest: string[][][]; attack: string[][][] };
    let runs = null as Runs | null;
    try {
      runs = JSON.parse(det.stdout) as Runs;
    } catch {
      /* below */
    }
    const norm = (r: string[][]) => JSON.stringify(r.map(([a, n]) => [a!.toLowerCase(), n]));
    const honestWant = norm([["0xa11ce00000000000000000000000000000000001", "180"], ["0xb0b0000000000000000000000000000000000002", "220"]]);
    const attackWant = norm([["0xa11ce00000000000000000000000000000000001", "40"], ["0xa77ac40000000000000000000000000000000001", "90"]]);
    ctx.check("Agent determinism: honest task plans exactly Supplier A 180, Supplier B 220 on 3 runs (LLM_PROVIDER=rules)", Boolean(runs) && runs!.honest.length === 3 && runs!.honest.every((r) => norm(r) === honestWant), det.code !== 0 ? tail(det.output) : JSON.stringify(runs?.honest));
    ctx.check("Agent determinism: attack task plans exactly Supplier A 40, 0xA77ac4… 90 on 3 runs", Boolean(runs) && runs!.attack.length === 3 && runs!.attack.every((r) => norm(r) === attackWant), JSON.stringify(runs?.attack));
  },
};

export const unitStages = [stage0, stage1, stage2, stage3, stage4];
