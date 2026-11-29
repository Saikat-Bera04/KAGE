import { spawn } from "node:child_process";

const violet = (s: string) => `\x1b[38;2;155;140;255m${s}\x1b[0m`;
const mint = (s: string) => `\x1b[38;2;142;240;196m${s}\x1b[0m`;

function start(name: string, color: (s: string) => string, cwd: string) {
  const child = spawn("npx", ["tsx", "watch", "src/index.ts"], {
    cwd,
    shell: process.platform === "win32",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const prefix = color(`[${name}]`);
  const pipeLines = (stream: NodeJS.ReadableStream, out: NodeJS.WriteStream) => {
    let buf = "";
    stream.on("data", (chunk: Buffer) => {
      buf += chunk.toString("utf8");
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() ?? "";
      for (const line of lines) out.write(`${prefix} ${line}\n`);
    });
  };
  pipeLines(child.stdout, process.stdout);
  pipeLines(child.stderr, process.stderr);
  return child;
}

const op = start("operator", violet, "operator");
const wt = start("watchtower", mint, "watchtower");
const stop = (sig: NodeJS.Signals) => {
  op.kill(sig);
  wt.kill(sig);
  process.exit(0);
};
process.on("SIGINT", () => stop("SIGINT"));
process.on("SIGTERM", () => stop("SIGTERM"));
