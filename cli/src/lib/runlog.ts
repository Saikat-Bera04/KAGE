import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { REPO_ROOT, RUNS_DIR, txLink, type DemoEnv } from "./env.js";

export interface TxRecord {
  label: string;
  hash: string;
  url: string;
}

export interface RunLogData {
  name: string;
  network: string;
  startedAt: string;
  finishedAt?: string;
  ok: boolean;
  settlement: string;
  txs: TxRecord[];
  facts: Record<string, unknown>;
  error?: string;
}

/** Writes cli/runs/<timestamp>-<name>.json and appends a section to DEPLOYMENTS.md. */
export class RunLog {
  readonly data: RunLogData;
  constructor(
    readonly env: DemoEnv,
    name: string,
    private readonly enabled: boolean,
  ) {
    this.data = {
      name,
      network: env.network,
      startedAt: new Date().toISOString(),
      ok: false,
      settlement: env.settlement,
      txs: [],
      facts: {},
    };
  }

  tx(label: string, hash: string): void {
    if (this.data.txs.some((t) => t.hash === hash && t.label === label)) return;
    this.data.txs.push({ label, hash, url: txLink(this.env, hash) });
  }

  fact(key: string, value: unknown): void {
    this.data.facts[key] = typeof value === "bigint" ? value.toString() : value;
  }

  save(ok: boolean, error?: string): string | null {
    this.data.ok = ok;
    this.data.finishedAt = new Date().toISOString();
    if (error) this.data.error = error;
    if (!this.enabled) return null;
    mkdirSync(RUNS_DIR, { recursive: true });
    const stamp = this.data.startedAt.replace(/[:.]/g, "-");
    const file = resolve(RUNS_DIR, `${stamp}-${this.env.network}-${this.data.name}.json`);
    writeFileSync(file, JSON.stringify(this.data, null, 2) + "\n");
    if (this.env.network === "diana") this.appendDeployments(file);
    return file;
  }

  private appendDeployments(file: string): void {
    const path = resolve(REPO_ROOT, "DEPLOYMENTS.md");
    const rel = file.slice(REPO_ROOT.length + 1);
    const lines = [
      "",
      `### Run: ${this.data.name} · ${this.data.startedAt} · ${this.data.ok ? "ok" : "FAILED"}`,
      "",
      `Log: [${rel}](${rel})`,
      "",
      "| Step | Transaction |",
      "|---|---|",
      ...this.data.txs.map((t) => `| ${t.label} | [${t.hash.slice(0, 10)}…${t.hash.slice(-6)}](${t.url}) |`),
      "",
    ];
    if (!existsSync(path)) writeFileSync(path, "# Deployments\n\n## Recorded runs\n");
    appendFileSync(path, lines.join("\n"));
  }
}

/** Most recent successful run log with this name on this network. */
export function latestRun(network: string, name: string): RunLogData | null {
  if (!existsSync(RUNS_DIR)) return null;
  const files = readdirSync(RUNS_DIR)
    .filter((f) => f.endsWith(`-${network}-${name}.json`))
    .sort()
    .reverse();
  for (const f of files) {
    const data = JSON.parse(readFileSync(resolve(RUNS_DIR, f), "utf8")) as RunLogData;
    if (data.ok) return data;
  }
  return null;
}
