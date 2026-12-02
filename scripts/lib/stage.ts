/**
 * Stage runner: one stage = a name, a gate flag, a timeout and an async body that runs
 * commands and records test cases, artefacts, metrics and notes.
 */
import { relative, resolve } from "node:path";
import { c, killAll, run, type RunOptions, type RunResult } from "./proc.js";

export const ROOT = resolve(import.meta.dirname, "../..");
export const ARTEFACTS = resolve(ROOT, "test-artefacts");

export type CaseStatus = "passed" | "failed" | "skipped";

export interface TestCase {
  name: string;
  status: CaseStatus;
  message?: string;
  /** file:line, repo-relative where possible. */
  location?: string;
  durationMs?: number;
  /** false: a failure is recorded but does not fail the stage (e.g. 6d/6e, 7). */
  gate?: boolean;
}

export interface TxRef {
  label: string;
  hash: string;
  url: string;
}

export interface StageResult {
  id: number;
  name: string;
  gate: boolean;
  status: "passed" | "failed" | "skipped" | "timeout";
  startedAt: string;
  durationMs: number;
  tests: TestCase[];
  artefacts: string[];
  notes: string[];
  metrics: Record<string, unknown>;
  txs: TxRef[];
  skipReason?: string;
}

export interface Flags {
  ci: boolean;
  diana: boolean;
  yes: boolean;
  keepStack: boolean;
  from: number;
  only: number[] | null;
}

export class SkipStage extends Error {}

export class StageCtx {
  readonly result: StageResult;
  constructor(
    readonly stage: Stage,
    readonly flags: Flags,
    readonly signal: AbortSignal,
    /** Results of stages that already ran in this invocation. */
    readonly previous: Map<number, StageResult>,
  ) {
    this.result = {
      id: stage.id,
      name: stage.name,
      gate: stage.gate,
      status: "passed",
      startedAt: new Date().toISOString(),
      durationMs: 0,
      tests: [],
      artefacts: [],
      notes: [],
      metrics: {},
      txs: [],
    };
  }

  get dir(): string {
    return resolve(ARTEFACTS, `stage-${this.stage.id}`);
  }

  log(msg: string): void {
    process.stdout.write(`  ${msg}\n`);
  }

  /** Runs a command with the stage's abort signal and a `[tag]` prefix. */
  exec(tag: string, cmd: string, args: string[], opts: RunOptions = {}): Promise<RunResult> {
    this.log(c.dim(`$ ${[cmd, ...args].join(" ")}${opts.cwd ? `   (in ${relative(ROOT, opts.cwd) || "."})` : ""}`));
    return run(cmd, args, {
      prefix: c.dim(`  │ [${tag}]`),
      signal: this.signal,
      ...opts,
      env: { ...(this.flags.ci ? { CI: "1", NO_COLOR: "1", FORCE_COLOR: "0" } : {}), ...opts.env },
    });
  }

  add(tc: TestCase): void {
    this.result.tests.push(tc);
    const mark = tc.status === "passed" ? c.green("✓") : tc.status === "failed" ? c.red("✗") : c.yellow("○");
    this.log(`${mark} ${tc.name}${tc.status !== "passed" && tc.message ? c.dim(`  ${tc.message.split("\n")[0]!.slice(0, 200)}`) : ""}`);
  }

  addMany(tcs: TestCase[], opts: { echoPassed?: boolean } = {}): void {
    for (const tc of tcs) {
      if (tc.status === "passed" && !opts.echoPassed) this.result.tests.push(tc);
      else this.add(tc);
    }
  }

  check(name: string, ok: boolean, message?: string, location?: string): boolean {
    this.add({ name, status: ok ? "passed" : "failed", message: ok ? message : message ?? "failed", location });
    return ok;
  }

  /** Like check(), but a failure does not fail the stage. */
  soft(name: string, ok: boolean, message?: string, location?: string): boolean {
    this.add({ name, status: ok ? "passed" : "failed", message: ok ? message : message ?? "failed", location, gate: false });
    return ok;
  }

  skip(name: string, reason: string): void {
    this.add({ name, status: "skipped", message: reason });
  }

  /** Runs `fn` as one named test case: passes unless it throws. */
  async test(name: string, fn: () => Promise<string | void>, location?: string): Promise<boolean> {
    const t0 = Date.now();
    try {
      const msg = await fn();
      this.add({ name, status: "passed", message: msg || undefined, durationMs: Date.now() - t0, location });
      return true;
    } catch (err) {
      if (err instanceof SkipStage) {
        this.add({ name, status: "skipped", message: err.message });
        return true;
      }
      const message = err instanceof Error ? err.message : String(err);
      this.add({ name, status: "failed", message, durationMs: Date.now() - t0, location });
      return false;
    }
  }

  artefact(path: string): void {
    const rel = relative(ROOT, path);
    if (!this.result.artefacts.includes(rel)) this.result.artefacts.push(rel);
  }

  note(s: string): void {
    this.result.notes.push(s);
    this.log(c.cyan(`ℹ ${s}`));
  }

  metric(key: string, value: unknown): void {
    this.result.metrics[key] = value;
  }

  tx(t: TxRef): void {
    if (!this.result.txs.some((x) => x.hash === t.hash && x.label === t.label)) this.result.txs.push(t);
  }
}

export interface Stage {
  id: number;
  name: string;
  gate: boolean;
  timeoutMs: number;
  run(ctx: StageCtx): Promise<void>;
}

export function counts(r: StageResult): { passed: number; failed: number; skipped: number } {
  return {
    passed: r.tests.filter((t) => t.status === "passed").length,
    failed: r.tests.filter((t) => t.status === "failed").length,
    skipped: r.tests.filter((t) => t.status === "skipped").length,
  };
}

const fmtS = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

export async function runStage(
  stage: Stage,
  flags: Flags,
  previous: Map<number, StageResult>,
  parentSignal: AbortSignal,
): Promise<StageResult> {
  process.stdout.write(`\n${c.violet("◐")} ${c.bold(`stage ${stage.id} · ${stage.name}`)}${stage.gate ? c.dim("  (gate)") : ""}${c.dim(`  · timeout ${Math.round(stage.timeoutMs / 60000)} min`)}\n`);
  const ac = new AbortController();
  const onParent = () => ac.abort();
  parentSignal.addEventListener("abort", onParent, { once: true });
  const ctx = new StageCtx(stage, flags, ac.signal, previous);
  const t0 = Date.now();
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<"timeout">((r) => {
    timer = setTimeout(() => r("timeout"), stage.timeoutMs);
  });
  try {
    const outcome = await Promise.race([stage.run(ctx).then(() => "done" as const), timeout]);
    if (outcome === "timeout") {
      ac.abort();
      await killAll();
      ctx.result.status = "timeout";
      ctx.add({ name: `stage ${stage.id} finished within ${fmtS(stage.timeoutMs)}`, status: "failed", message: "timed out; child processes killed" });
    }
  } catch (err) {
    if (err instanceof SkipStage) {
      ctx.result.status = "skipped";
      ctx.result.skipReason = err.message;
    } else {
      const message = err instanceof Error ? (err.stack ?? err.message) : String(err);
      ctx.add({ name: `stage ${stage.id} ran to completion`, status: "failed", message });
    }
  } finally {
    clearTimeout(timer);
    parentSignal.removeEventListener("abort", onParent);
  }
  if (parentSignal.aborted && ctx.result.status === "passed") {
    ctx.result.status = "failed";
    ctx.add({ name: "not interrupted", status: "failed", message: "interrupted (Ctrl-C)" });
  }
  ctx.result.durationMs = Date.now() - t0;
  const n = counts(ctx.result);
  const gatingFailures = ctx.result.tests.filter((t) => t.status === "failed" && t.gate !== false).length;
  if (ctx.result.status === "passed" && gatingFailures > 0) ctx.result.status = "failed";
  if (ctx.result.status === "skipped") {
    process.stdout.write(`${c.yellow("○")} skipped · ${ctx.result.skipReason}\n`);
  } else if (ctx.result.status === "passed") {
    process.stdout.write(`${c.green("✓")} ${n.passed} passed${n.skipped ? ` · ${n.skipped} skipped` : ""}${n.failed ? c.yellow(` · ${n.failed} non-gating failure(s)`) : ""} · ${fmtS(ctx.result.durationMs)}\n`);
  } else {
    process.stdout.write(`${c.red("✗")} ${ctx.result.status === "timeout" ? "timed out" : "failed"} · ${n.failed} failed, ${n.passed} passed · ${fmtS(ctx.result.durationMs)} · see test-report.md#stage-${stage.id}\n`);
  }
  return ctx.result;
}
