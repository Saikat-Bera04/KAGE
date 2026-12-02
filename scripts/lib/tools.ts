/** Paths and small helpers shared by the stages. */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT } from "./stage.js";

export const P = {
  contracts: resolve(ROOT, "contracts"),
  sdk: resolve(ROOT, "packages/kage-sdk"),
  operator: resolve(ROOT, "operator"),
  watchtower: resolve(ROOT, "watchtower"),
  agent: resolve(ROOT, "agent"),
  cli: resolve(ROOT, "cli"),
  frontend: resolve(ROOT, "frontend"),
  kageJs: resolve(ROOT, "packages/kage-sdk/dist/cli/index.js"),
  tsx: resolve(ROOT, "node_modules/tsx/dist/cli.mjs"),
  vitest: resolve(ROOT, "node_modules/vitest/vitest.mjs"),
  esbuild: resolve(ROOT, "node_modules/.bin/esbuild"),
};

/** The agent's Python: AGENT_PYTHON, else agent/.venv, else python3 (CI installs into it). */
export function agentPython(): string {
  if (process.env.AGENT_PYTHON) return process.env.AGENT_PYTHON;
  const venv = resolve(P.agent, ".venv/bin/python");
  return existsSync(venv) ? venv : "python3";
}

export function tail(text: string, lines = 25): string {
  return text.split("\n").slice(-lines).join("\n");
}

export function ensureDir(p: string): string {
  mkdirSync(p, { recursive: true });
  return p;
}

export function readJson<T>(p: string): T {
  return JSON.parse(readFileSync(p, "utf8")) as T;
}

export function which(cmd: string): string | null {
  try {
    return execFileSync("sh", ["-c", `command -v ${cmd}`], { encoding: "utf8" }).trim() || null;
  } catch {
    return null;
  }
}

export function versionOf(cmd: string, args = ["--version"]): string | null {
  try {
    return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 20_000 }).trim().split("\n")[0]!;
  } catch {
    return null;
  }
}

/** Compares dotted versions: a >= b. */
export function atLeast(v: string, min: string): boolean {
  const a = (v.match(/\d+(\.\d+)*/)?.[0] ?? "0").split(".").map(Number);
  const b = min.split(".").map(Number);
  for (let i = 0; i < b.length; i++) {
    if ((a[i] ?? 0) > b[i]!) return true;
    if ((a[i] ?? 0) < b[i]!) return false;
  }
  return true;
}

export const ROLE_KEYS = ["deployer", "operator", "watchtower", "agent", "user"] as const;
