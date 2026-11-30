/**
 * Writes test-report.md and test-report.json from the stage results.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { counts, ROOT, type StageResult } from "./stage.js";

export interface MatrixRow {
  scenario: string;
  expected: string;
  /** Stage ids and test-name fragments that cover the row. */
  coveredBy: Array<{ stage: number; match: RegExp | string; label?: string }>;
}

export interface Report {
  date: string;
  commit: string;
  branch: string;
  dirty: boolean;
  flags: string[];
  durationMs: number;
  stages: StageResult[];
  matrix: Array<{ scenario: string; expected: string; ok: boolean | null; covered: string[]; missing: string[] }>;
  processesLeft: Array<{ pid: number; command: string }>;
}

function git(args: string[]): string {
  try {
    return execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

export function gitInfo(): { commit: string; branch: string; dirty: boolean } {
  return {
    commit: git(["rev-parse", "--short=12", "HEAD"]),
    branch: git(["rev-parse", "--abbrev-ref", "HEAD"]),
    dirty: git(["status", "--porcelain"]).length > 0,
  };
}

/** A matrix row is ✓ when every listed stage ran and a matching test passed in it. */
export function evaluateMatrix(rows: MatrixRow[], stages: StageResult[]): Report["matrix"] {
  return rows.map((row) => {
    const covered: string[] = [];
    const missing: string[] = [];
    let anyFailed = false;
    let anyMissing = false;
    for (const cov of row.coveredBy) {
      const st = stages.find((s) => s.id === cov.stage);
      const label = cov.label ?? `${cov.stage}`;
      if (!st || st.status === "skipped") {
        missing.push(`${label} (not run)`);
        anyMissing = true;
        continue;
      }
      const hits = st.tests.filter((t) => (typeof cov.match === "string" ? t.name.includes(cov.match) : cov.match.test(t.name)));
      const passed = hits.filter((t) => t.status === "passed");
      if (passed.length > 0 && hits.every((t) => t.status !== "failed")) covered.push(`${label}: ${passed[0]!.name}${passed.length > 1 ? ` (+${passed.length - 1})` : ""}`);
      else if (hits.length === 0) {
        missing.push(`${label} (no matching test)`);
        anyMissing = true;
      } else {
        missing.push(`${label}: ${hits.find((t) => t.status !== "passed")!.name} ${hits.some((t) => t.status === "failed") ? "failed" : "skipped"}`);
        anyFailed = true;
      }
    }
    return { scenario: row.scenario, expected: row.expected, ok: anyFailed ? false : anyMissing ? (covered.length ? null : false) : true, covered, missing };
  });
}

const fmtS = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
const STATUS = { passed: "✓ passed", failed: "✗ failed", timeout: "✗ timed out", skipped: "○ skipped" } as const;

export function writeReport(report: Report): { md: string; json: string } {
  const mdPath = resolve(ROOT, "test-report.md");
  const jsonPath = resolve(ROOT, "test-report.json");
  const L: string[] = [];
  const ok = report.stages.every((s) => s.status === "passed" || s.status === "skipped" || (!s.gate && s.status !== "timeout")) && report.stages.every((s) => !s.gate || s.status !== "failed");
  L.push("# Kage test report", "");
  L.push(`- **Date:** ${report.date}`);
  L.push(`- **Commit:** \`${report.commit}\` on \`${report.branch}\`${report.dirty ? " (working tree has uncommitted changes)" : ""}`);
  L.push(`- **Command:** \`npm run test:all${report.flags.length ? ` -- ${report.flags.join(" ")}` : ""}\``);
  L.push(`- **Total time:** ${fmtS(report.durationMs)}`);
  L.push(`- **Result:** ${ok ? "✓ every gate passed" : "✗ a gate failed"}`);
  L.push(`- **Processes left running:** ${report.processesLeft.length === 0 ? "none" : report.processesLeft.map((p) => `\`${p.pid} ${p.command.slice(0, 80)}\``).join(", ")}`);
  L.push("", "## Summary", "", "| Stage | Gate | Result | Passed | Failed | Skipped | Time |", "|---|---|---|---|---|---|---|");
  for (const s of report.stages) {
    const n = counts(s);
    L.push(`| [${s.id} · ${s.name}](#stage-${s.id}) | ${s.gate ? "gate" : "—"} | ${STATUS[s.status]} | ${n.passed} | ${n.failed} | ${n.skipped} | ${fmtS(s.durationMs)} |`);
  }
  for (const s of report.stages) {
    const n = counts(s);
    L.push("", `<a id="stage-${s.id}"></a>`, "", `## Stage ${s.id} · ${s.name}`, "");
    L.push(`${STATUS[s.status]} · ${n.passed} passed · ${n.failed} failed · ${n.skipped} skipped · ${fmtS(s.durationMs)}${s.skipReason ? ` · ${s.skipReason}` : ""}`);
    if (s.notes.length) {
      L.push("", "**Notes**", "");
      for (const note of s.notes) L.push(`- ${note}`);
    }
    if (Object.keys(s.metrics).length) {
      L.push("", "**Measurements**", "", "| Metric | Value |", "|---|---|");
      for (const [k, v] of Object.entries(s.metrics)) L.push(`| ${esc(k)} | ${esc(typeof v === "string" ? v : JSON.stringify(v))} |`);
    }
    const failed = s.tests.filter((t) => t.status === "failed");
    if (failed.length) {
      L.push("", "**Failures**", "", "| Test | Message | Location |", "|---|---|---|");
      for (const t of failed) L.push(`| ${esc(t.name)} | ${esc((t.message ?? "").slice(0, 400))} | ${t.location ? `\`${t.location}\`` : ""} |`);
    }
    const skipped = s.tests.filter((t) => t.status === "skipped");
    if (skipped.length) {
      L.push("", "**Skipped**", "");
      for (const t of skipped) L.push(`- ${t.name}${t.message ? `: ${t.message}` : ""}`);
    }
    // Named checks (not individual unit tests) are listed so the report shows what was asserted.
    const named = s.tests.filter((t) => t.status === "passed" && !t.location);
    if (named.length && named.length <= 60) {
      L.push("", "**Checks passed**", "");
      for (const t of named) L.push(`- ✓ ${t.name}${t.message ? ` · ${t.message}` : ""}`);
    }
    if (s.txs.length) {
      L.push("", "**Transactions**", "", "| Step | Transaction |", "|---|---|");
      for (const t of s.txs) L.push(`| ${esc(t.label)} | ${t.url.startsWith("http") ? `[${t.hash}](${t.url})` : `\`${t.hash}\``} |`);
    }
    if (s.artefacts.length) {
      L.push("", "**Artefacts**", "");
      for (const a of s.artefacts) L.push(`- [${a}](${a})`);
    }
  }
  if (report.matrix.length) {
    L.push("", "## Scenario matrix", "", "| Scenario | Expected | Result | Covered by |", "|---|---|---|---|");
    for (const m of report.matrix) {
      const mark = m.ok === true ? "✓" : m.ok === false ? "✗" : "◐ partial";
      L.push(`| ${esc(m.scenario)} | ${esc(m.expected)} | ${mark} | ${esc([...m.covered, ...m.missing.map((x) => `missing: ${x}`)].join("; "))} |`);
    }
  }
  L.push("");
  writeFileSync(mdPath, L.join("\n"));
  writeFileSync(jsonPath, JSON.stringify(report, null, 2) + "\n");
  return { md: mdPath, json: jsonPath };
}
