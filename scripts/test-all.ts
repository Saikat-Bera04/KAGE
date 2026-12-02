/**
 * npm run test:all [-- flags]: the complete Kage testing workflow, stages 0–9 in order.
 *
 *   0 Environment (gate)          5 Local end to end (gate)
 *   1 Spec parity (gate)          6 Frontend (gate for 6a–6c)
 *   2 Contracts (gate)            7 Resilience (not a gate)
 *   3 SDK and CLI (gate)          8 Privacy and security (gate)
 *   4 Services, unit (gate)       9 Diana testnet (only with --diana)
 *
 * Flags:
 *   --from <n>     start at stage n          --only <n[,m]>  run only these stages
 *   --diana        include stage 9           --yes           no confirmation prompts
 *   --keep-stack   leave the local stack up  --ci            no colours, no prompts, no stage 9
 *
 * A failing gate stops the run. Every run writes test-report.md and test-report.json and
 * ends with a process check: no Anvil / service / browser process may be left behind.
 */
import { evaluateMatrix, gitInfo, writeReport } from "./lib/report.js";
import { c, findProcesses, killAll, sleep } from "./lib/proc.js";
import { ROOT, runStage, type Flags, type StageResult } from "./lib/stage.js";
import { ALL_STAGES, MATRIX } from "./stages/index.js";
import { down, readState } from "./local-stack.js";

function parseArgs(argv: string[]): Flags {
  const get = (name: string) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const ci = argv.includes("--ci") || process.env.CI === "true";
  const only = get("--only");
  return {
    ci,
    diana: argv.includes("--diana") && !ci,
    yes: argv.includes("--yes"),
    keepStack: argv.includes("--keep-stack"),
    from: Number(get("--from") ?? 0),
    only: only ? only.split(",").map(Number) : null,
  };
}

/** Processes this repo's test run could have left behind. */
function leftovers(): Array<{ pid: number; command: string }> {
  return findProcesses([
    "anvil --port 8545",
    `${ROOT}/operator`,
    `${ROOT}/watchtower`,
    "kage_agent",
    "scripts/lib/rpc-proxy.ts",
    `${ROOT}/frontend/node_modules/next`,
    "next start -p 310",
    "ms-playwright",
  ]).filter((p) => !p.command.includes("test-all.ts"));
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const flags = parseArgs(argv);
  const t0 = Date.now();
  const git = gitInfo();
  process.stdout.write(`${c.violet("◐")} ${c.bold("kage · test:all")}  ${c.dim(`${git.commit} on ${git.branch}${git.dirty ? " (dirty)" : ""} · ${flags.ci ? "CI" : "local"}${flags.diana ? " · with Diana" : ""}`)}\n`);

  const selected = ALL_STAGES.filter((s) => (flags.only ? flags.only.includes(s.id) : s.id >= flags.from)).filter((s) => s.id !== 9 || flags.diana || (flags.only?.includes(9) && !flags.ci));
  if (selected.some((s) => s.id === 9) && !flags.diana && !flags.only?.includes(9)) selected.splice(selected.findIndex((s) => s.id === 9), 1);

  const results = new Map<number, StageResult>();
  const ac = new AbortController();
  let interrupted = false;
  const onSigint = () => {
    if (interrupted) process.exit(130);
    interrupted = true;
    process.stdout.write(`\n${c.yellow("Interrupted: stopping child processes…")}\n`);
    ac.abort();
  };
  process.on("SIGINT", onSigint);
  process.on("SIGTERM", onSigint);

  let stopped: string | null = null;
  try {
    for (const stage of selected) {
      if (ac.signal.aborted) break;
      const r = await runStage(stage, flags, results, ac.signal);
      results.set(stage.id, r);
      if (stage.gate && (r.status === "failed" || r.status === "timeout")) {
        stopped = `gate stage ${stage.id} (${stage.name}) failed`;
        break;
      }
    }
  } finally {
    await killAll();
    const stack = readState();
    if (stack && (!flags.keepStack || stopped || interrupted)) {
      process.stdout.write(c.dim("\nStopping the local stack…\n"));
      await down({ log: (m) => process.stdout.write(c.dim(`  ${m}\n`)) });
    } else if (stack) {
      process.stdout.write(`\n${c.cyan("--keep-stack: the local stack is still running (npm run stack:down to stop it).")}\n`);
    }
  }

  // Process check: give killed processes a moment to exit.
  let left = leftovers();
  for (let i = 0; i < 10 && left.length && !flags.keepStack; i++) {
    await sleep(500);
    left = leftovers();
  }
  if (flags.keepStack) left = [];

  const stages = [...results.values()];
  const report = {
    date: new Date().toISOString(),
    ...git,
    flags: argv,
    durationMs: Date.now() - t0,
    stages,
    matrix: evaluateMatrix(MATRIX, stages),
    processesLeft: left,
  };
  const files = writeReport(report);

  process.stdout.write(`\n${c.bold("Summary")}\n`);
  for (const s of stages) {
    const mark = s.status === "passed" ? c.green("✓") : s.status === "skipped" ? c.yellow("○") : c.red("✗");
    const n = s.tests.reduce((a, t) => ({ ...a, [t.status]: a[t.status] + 1 }), { passed: 0, failed: 0, skipped: 0 });
    process.stdout.write(`  ${mark} stage ${s.id} · ${s.name.padEnd(28)} ${String(n.passed).padStart(4)} passed ${n.failed ? c.red(`${n.failed} failed`) : ""}${n.skipped ? c.dim(` ${n.skipped} skipped`) : ""}  ${c.dim(`${(s.durationMs / 1000).toFixed(1)} s`)}\n`);
  }
  const matrixOk = report.matrix.filter((m) => m.ok === true).length;
  if (report.matrix.length) process.stdout.write(`  scenario matrix: ${matrixOk}/${report.matrix.length} ✓\n`);
  process.stdout.write(`  processes left running: ${left.length === 0 ? c.green("none") : c.red(left.map((p) => p.pid).join(", "))}\n`);
  process.stdout.write(`\nReport: ${files.md}\n`);

  const gateFailed = stages.some((s) => s.gate && (s.status === "failed" || s.status === "timeout"));
  if (stopped) process.stdout.write(`${c.red(`✗ Stopped: ${stopped}.`)}\n`);
  else if (!gateFailed && !interrupted && left.length === 0) process.stdout.write(`${c.green("✓ All gates passed.")}\n`);
  process.exitCode = gateFailed || interrupted || left.length > 0 ? 1 : 0;
}

main().catch(async (err) => {
  process.stderr.write(`${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`);
  await killAll();
  if (readState()) await down({ log: () => undefined });
  process.exitCode = 1;
});
