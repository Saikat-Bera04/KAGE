import pc from "picocolors";

const t0 = Date.now();
const isTty = Boolean(process.stdout.isTTY);

function stamp(): string {
  const d = new Date();
  const hms = d.toTimeString().slice(0, 8);
  return pc.dim(`${hms} +${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s`);
}

function line(glyph: string, text: string): void {
  process.stdout.write(`${stamp()}  ${glyph} ${text}\n`);
}

export const narrate = {
  title(text: string): void {
    process.stdout.write(`\n${pc.bold(pc.magenta("◐"))} ${pc.bold(text)}\n\n`);
  },
  step(text: string): void {
    line(pc.cyan("›"), pc.bold(text));
  },
  info(text: string): void {
    line(" ", pc.dim(text));
  },
  ok(text: string): void {
    line(pc.green("✓"), text);
  },
  breach(text: string): void {
    line(pc.red("✗"), pc.red(pc.bold(text)));
  },
  warn(text: string): void {
    line(pc.yellow("!"), pc.yellow(text));
  },
  fail(text: string): never {
    line(pc.red("✗"), pc.red(text));
    process.exitCode = 1;
    throw new DemoFailure(text);
  },
  closing(text: string): void {
    process.stdout.write(`\n   ${pc.bold(text)}\n\n`);
  },
};

export class DemoFailure extends Error {}

const FRAMES = ["◐", "◓", "◑", "◒"];

/** Polls fn until it returns a non-undefined value; shows a spinner with elapsed time. */
export async function waitFor<T>(
  label: string,
  fn: () => Promise<T | undefined>,
  opts: { timeoutMs?: number; intervalMs?: number; render?: () => string } = {},
): Promise<T> {
  const timeoutMs = opts.timeoutMs ?? 120_000;
  const intervalMs = opts.intervalMs ?? 1000;
  const start = Date.now();
  let frame = 0;
  const draw = () => {
    if (!isTty) return;
    const secs = ((Date.now() - start) / 1000).toFixed(0);
    const extra = opts.render ? ` ${opts.render()}` : "";
    process.stdout.write(`\r\x1b[2K${stamp()}  ${pc.magenta(FRAMES[frame++ % 4]!)} ${label}${extra} ${pc.dim(`${secs}s`)}`);
  };
  const timer = isTty ? setInterval(draw, 120) : null;
  if (!isTty) line(pc.magenta("…"), label);
  try {
    for (;;) {
      let value: T | undefined;
      try {
        value = await fn();
      } catch (err) {
        if (err instanceof DemoFailure) throw err;
        value = undefined;
      }
      if (value !== undefined) return value;
      if (Date.now() - start > timeoutMs) {
        throw new DemoFailure(`Timed out after ${Math.round(timeoutMs / 1000)}s: ${label}`);
      }
      await new Promise((r) => setTimeout(r, intervalMs));
    }
  } finally {
    if (timer) clearInterval(timer);
    if (isTty) process.stdout.write("\r\x1b[2K");
  }
}

export async function confirm(question: string, yes: boolean): Promise<void> {
  if (yes || !process.stdin.isTTY) return;
  const { createInterface } = await import("node:readline/promises");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const ans = (await rl.question(`${question} [y/N] `)).trim().toLowerCase();
  rl.close();
  if (ans !== "y" && ans !== "yes") throw new DemoFailure("Cancelled.");
}

export function fmtUnits(base: bigint, decimals = 6): string {
  const s = base.toString().padStart(decimals + 1, "0");
  const whole = s.slice(0, -decimals);
  const frac = s.slice(-decimals).replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole;
}

export function short(hex: string, n = 6): string {
  return hex.length > 2 + n * 2 ? `${hex.slice(0, 2 + n)}…${hex.slice(-4)}` : hex;
}
