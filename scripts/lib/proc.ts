/**
 * Process helpers for the test runner and the local stack.
 *
 * Every child is spawned in its own process group (detached) so a kill reaches the
 * whole tree (npx → tsx → node, next → workers), and every child is tracked so
 * `killAll()` on timeout / Ctrl-C leaves nothing behind.
 */
import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { closeSync, createWriteStream, existsSync, mkdirSync, openSync, readFileSync, readSync, statSync, type WriteStream } from "node:fs";
import { dirname } from "node:path";

export const COLOR = !process.env.NO_COLOR && process.stdout.isTTY && !process.argv.includes("--ci");
const paint = (code: string) => (s: string) => (COLOR ? `\x1b[${code}m${s}\x1b[0m` : s);
export const c = {
  dim: paint("2"),
  bold: paint("1"),
  red: paint("31"),
  green: paint("32"),
  yellow: paint("33"),
  cyan: paint("36"),
  violet: paint("38;2;155;140;255"),
};

/** Strips ANSI escapes (for log files and parsing). */
export function stripAnsi(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07/g, "");
}

const tracked = new Set<ChildProcess>();

function killGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal);
  } catch {
    try {
      process.kill(pid, signal);
    } catch {
      /* already gone */
    }
  }
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** SIGTERM the group, then SIGKILL after `graceMs`. Resolves once the leader is gone. */
export async function killTree(pid: number, graceMs = 3000): Promise<void> {
  if (!isAlive(pid)) return;
  killGroup(pid, "SIGTERM");
  const deadline = Date.now() + graceMs;
  while (isAlive(pid) && Date.now() < deadline) await sleep(100);
  if (isAlive(pid)) killGroup(pid, "SIGKILL");
  // The group may outlive the leader by a moment.
  killGroup(pid, "SIGKILL");
}

export async function killAll(): Promise<void> {
  await Promise.all([...tracked].map((ch) => (ch.pid ? killTree(ch.pid, 2000) : undefined)));
  tracked.clear();
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Line-buffered prefixer: writes `prefix line` to stdout (unless quiet) and the raw line to `sink`. */
export function lineSplitter(prefix: string, opts: { quiet?: boolean; sink?: WriteStream; collect?: string[] }) {
  let buf = "";
  const emit = (line: string) => {
    if (!opts.quiet) process.stdout.write(`${prefix} ${COLOR ? line : stripAnsi(line)}\n`);
    opts.sink?.write(stripAnsi(line) + "\n");
    opts.collect?.push(line);
  };
  return {
    push(chunk: Buffer | string) {
      buf += chunk.toString();
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() ?? "";
      for (const l of lines) emit(l);
    },
    flush() {
      if (buf) emit(buf);
      buf = "";
    },
  };
}

export interface RunOptions {
  cwd?: string;
  env?: Record<string, string | undefined>;
  /** Prefix for streamed output, e.g. "[forge]". */
  prefix?: string;
  timeoutMs?: number;
  /** Also write the output (ANSI stripped) to this file. */
  logFile?: string;
  quiet?: boolean;
  input?: string;
  signal?: AbortSignal;
}

export interface RunResult {
  code: number | null;
  /** stdout + stderr interleaved, ANSI kept. */
  output: string;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  aborted: boolean;
  durationMs: number;
}

/** Runs a command to completion, streaming prefixed output. Never rejects. */
export function run(cmd: string, args: string[], opts: RunOptions = {}): Promise<RunResult> {
  const started = Date.now();
  return new Promise((resolveRun) => {
    if (opts.logFile) mkdirSync(dirname(opts.logFile), { recursive: true });
    const sink = opts.logFile ? createWriteStream(opts.logFile, { flags: "a" }) : undefined;
    const env = { ...process.env, ...opts.env } as Record<string, string>;
    for (const [k, v] of Object.entries(opts.env ?? {})) if (v === undefined) delete env[k];
    const child = spawn(cmd, args, {
      cwd: opts.cwd,
      env,
      stdio: [opts.input !== undefined ? "pipe" : "ignore", "pipe", "pipe"],
      detached: true,
    });
    tracked.add(child);
    const all: string[] = [];
    let stdout = "";
    let stderr = "";
    const prefix = opts.prefix ?? c.dim(`[${cmd}]`);
    const out = lineSplitter(prefix, { quiet: opts.quiet, sink, collect: all });
    const err = lineSplitter(prefix, { quiet: opts.quiet, sink, collect: all });
    child.stdout!.on("data", (d: Buffer) => {
      stdout += d.toString();
      out.push(d);
    });
    child.stderr!.on("data", (d: Buffer) => {
      stderr += d.toString();
      err.push(d);
    });
    if (opts.input !== undefined) {
      child.stdin!.end(opts.input);
    }
    let timedOut = false;
    let aborted = false;
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          if (child.pid) void killTree(child.pid, 2000);
        }, opts.timeoutMs)
      : null;
    const onAbort = () => {
      aborted = true;
      if (child.pid) void killTree(child.pid, 2000);
    };
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    const finish = (code: number | null) => {
      if (timer) clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      out.flush();
      err.flush();
      sink?.end();
      tracked.delete(child);
      // Make sure grandchildren that ignored the leader's exit are gone too.
      if (child.pid) killGroup(child.pid, "SIGKILL");
      resolveRun({ code, output: all.join("\n"), stdout, stderr, timedOut, aborted, durationMs: Date.now() - started });
    };
    child.on("error", (e) => {
      stderr += e.message;
      all.push(e.message);
      finish(127);
    });
    child.on("exit", (code) => finish(code));
  });
}

export interface Daemon {
  name: string;
  pid: number;
  logFile: string;
}

/**
 * Starts a long-running process detached from this one, with stdout/stderr appended to
 * `logFile`. It survives this process exiting (for `stack:up`); stop it with killTree.
 */
export function startDaemon(
  name: string,
  cmd: string,
  args: string[],
  opts: { cwd: string; env: Record<string, string>; logFile: string },
): Daemon {
  mkdirSync(dirname(opts.logFile), { recursive: true });
  const fd = openSync(opts.logFile, "a");
  const child = spawn(cmd, args, {
    cwd: opts.cwd,
    env: { ...process.env, ...opts.env, FORCE_COLOR: "0", NO_COLOR: "1" },
    stdio: ["ignore", fd, fd],
    detached: true,
  });
  closeSync(fd);
  child.unref();
  if (!child.pid) throw new Error(`could not start ${name} (${cmd})`);
  return { name, pid: child.pid, logFile: opts.logFile };
}

/** Streams new lines of a log file to stdout with a prefix until stopped. */
export function tailFile(file: string, prefix: string, quiet = false): () => void {
  let pos = existsSync(file) ? statSync(file).size : 0;
  const lines = lineSplitter(prefix, { quiet });
  const timer = setInterval(() => {
    if (!existsSync(file)) return;
    const size = statSync(file).size;
    if (size < pos) pos = 0;
    if (size === pos) return;
    const fd = openSync(file, "r");
    const buf = Buffer.alloc(size - pos);
    try {
      readSync(fd, buf, 0, buf.length, pos);
    } finally {
      closeSync(fd);
    }
    pos = size;
    lines.push(buf);
  }, 250);
  return () => {
    clearInterval(timer);
    lines.flush();
  };
}

export function readText(file: string): string {
  return existsSync(file) ? readFileSync(file, "utf8") : "";
}

/** Polls `url` until it answers 2xx with `"ok": true` (or a body containing `expect`). */
export async function waitHealth(url: string, timeoutMs: number, expect?: string): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let last = "";
  for (;;) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
      const body = await res.text();
      const healthy = expect ? body.includes(expect) : /"ok"\s*:\s*true|"status"\s*:\s*"ok"/.test(body);
      if (res.ok && healthy) return;
      last = `HTTP ${res.status} ${body.slice(0, 120)}`;
    } catch (err) {
      last = err instanceof Error ? err.message : String(err);
    }
    if (Date.now() > deadline) throw new Error(`${url} not healthy after ${timeoutMs / 1000} s (${last})`);
    await sleep(300);
  }
}

/** True if something is listening on 127.0.0.1:port. */
export async function portInUse(port: number): Promise<boolean> {
  const { createConnection } = await import("node:net");
  return new Promise((r) => {
    const s = createConnection({ host: "127.0.0.1", port });
    s.once("connect", () => {
      s.destroy();
      r(true);
    });
    s.once("error", () => r(false));
  });
}

/** Processes still running whose command line mentions `needle` (excluding this process). */
export function findProcesses(needles: string[]): Array<{ pid: number; command: string }> {
  let out = "";
  try {
    out = execFileSync("ps", ["-Ao", "pid=,command="], { encoding: "utf8" });
  } catch {
    return [];
  }
  return out
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const sp = l.indexOf(" ");
      return { pid: Number(l.slice(0, sp)), command: l.slice(sp + 1) };
    })
    .filter((p) => p.pid !== process.pid && p.pid !== process.ppid && needles.some((n) => p.command.includes(n)))
    .filter((p) => !p.command.includes("ps -Ao"));
}
