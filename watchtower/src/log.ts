import pc from "picocolors";
import { explorerAddress, explorerTx, type Address, type Hex } from "@kage/sdk";

export type LogKind = "info" | "ok" | "err" | "breach";

function supportsOsc8(): boolean {
  if (!process.stdout.isTTY) return false;
  if (process.env.NO_COLOR) return false;
  return Boolean(
    process.env.WT_SESSION ||
      process.env.VSCODE_PID ||
      process.env.TERM_PROGRAM ||
      process.env.COLORTERM === "truecolor",
  );
}

export function shortHash(hash: string): string {
  if (!hash || hash.length <= 12) return hash;
  return `${hash.slice(0, 6)}…${hash.slice(-4)}`;
}

export function formatHashLink(
  hash: Hex | Address,
  kind: "tx" | "address" = "tx",
): string {
  const short = shortHash(hash);
  if (!supportsOsc8()) return short;
  const url =
    kind === "address"
      ? explorerAddress(hash as Address)
      : explorerTx(hash as Hex);
  return `\x1b]8;;${url}\x07${short}\x1b]8;;\x07`;
}

function formatTime(date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  const ss = String(date.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

export interface Logger {
  info(msg: string, meta?: Record<string, unknown>): void;
  ok(msg: string, meta?: Record<string, unknown>): void;
  error(msg: string, meta?: Record<string, unknown>): void;
  breach(msg: string, meta?: Record<string, unknown>): void;
  block(lines: string[], meta?: Record<string, unknown>): void;
}

export function createLogger(
  service: "operator" | "watchtower",
  format: "pretty" | "json" = "pretty",
): Logger {
  const mint = (s: string) =>
    process.stdout.isTTY && !process.env.NO_COLOR
      ? `\x1b[38;2;142;240;196m${s}\x1b[0m`
      : pc.green(s);
  const violet = (s: string) =>
    process.stdout.isTTY && !process.env.NO_COLOR
      ? `\x1b[38;2;155;140;255m${s}\x1b[0m`
      : pc.magenta(s);

  function write(
    kind: LogKind,
    msg: string,
    meta?: Record<string, unknown>,
  ): void {
    if (format === "json") {
      const payload = {
        ts: new Date().toISOString(),
        service,
        level: kind,
        msg,
        ...(meta ?? {}),
      };
      process.stdout.write(JSON.stringify(payload) + "\n");
      return;
    }

    const time = pc.dim(formatTime());
    const symbol =
      kind === "ok"
        ? mint("✓")
        : kind === "err"
          ? pc.red("✗")
          : kind === "breach"
            ? violet("⚡")
            : pc.white("●");

    process.stdout.write(`${time} ${symbol} ${msg}\n`);
  }

  return {
    info: (msg, meta) => write("info", msg, meta),
    ok: (msg, meta) => write("ok", msg, meta),
    error: (msg, meta) => write("err", msg, meta),
    breach: (msg, meta) => write("breach", msg, meta),
    block(lines: string[], meta?: Record<string, unknown>) {
      if (format === "json") {
        write("breach", lines.join(" | "), meta);
        return;
      }
      if (lines.length === 0) return;
      const [first, ...rest] = lines;
      write("breach", first!);
      for (const line of rest) {
        process.stdout.write(`           ${line}\n`);
      }
    },
  };
}
