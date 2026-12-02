/**
 * Turns test-runner output into TestCase lists: vitest JSON, forge text, pytest JUnit
 * XML and Playwright JSON.
 */
import { existsSync, readFileSync } from "node:fs";
import { relative } from "node:path";
import { stripAnsi } from "./proc.js";
import { ROOT, type TestCase } from "./stage.js";

const rel = (p: string) => (p.startsWith("/") ? relative(ROOT, p) : p);

interface VitestJson {
  testResults: Array<{
    name: string;
    message?: string;
    status?: string;
    assertionResults: Array<{
      fullName: string;
      status: "passed" | "failed" | "skipped" | "pending" | "todo";
      failureMessages?: string[];
      duration?: number;
      location?: { line: number; column: number };
    }>;
  }>;
}

export function parseVitestJson(file: string, prefix = ""): TestCase[] {
  if (!existsSync(file)) return [];
  const data = JSON.parse(readFileSync(file, "utf8")) as VitestJson;
  const out: TestCase[] = [];
  for (const f of data.testResults) {
    if (f.assertionResults.length === 0 && f.status === "failed") {
      out.push({ name: `${prefix}${rel(f.name)}`, status: "failed", message: stripAnsi(f.message ?? "suite failed"), location: rel(f.name) });
    }
    for (const a of f.assertionResults) {
      const failed = a.status === "failed";
      out.push({
        name: `${prefix}${a.fullName}`,
        status: failed ? "failed" : a.status === "passed" ? "passed" : "skipped",
        message: failed ? stripAnsi((a.failureMessages ?? []).join("\n")).slice(0, 2000) : undefined,
        location: `${rel(f.name)}${a.location ? `:${a.location.line}` : ""}`,
        durationMs: a.duration,
      });
    }
  }
  return out;
}

/** forge test text output: "Ran N tests for test/X.t.sol:XTest", "[PASS] name()", "[FAIL: reason] name()". */
export function parseForgeText(output: string): TestCase[] {
  const out: TestCase[] = [];
  let suite = "";
  let file = "";
  for (const raw of stripAnsi(output).split("\n")) {
    const line = raw.trim();
    const ran = line.match(/^Ran \d+ tests? for (\S+):(\w+)/);
    if (ran) {
      file = ran[1]!;
      suite = ran[2]!;
      continue;
    }
    const pass = line.match(/^\[PASS\] (\w+)\(/);
    if (pass) {
      out.push({ name: `${suite}::${pass[1]}`, status: "passed", location: file });
      continue;
    }
    const skip = line.match(/^\[SKIP(?::\s*(.*?))?\] (\w+)\(/);
    if (skip) {
      out.push({ name: `${suite}::${skip[2]}`, status: "skipped", message: skip[1] ?? "skipped (vm.skip)", location: file });
      continue;
    }
    const fail = line.match(/^\[FAIL(?::\s*(.*?))?\] (\w+)\(/);
    if (fail) out.push({ name: `${suite}::${fail[2]}`, status: "failed", message: fail[1] ?? "failed", location: file });
  }
  return out;
}

const unxml = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#10;/g, "\n").replace(/&amp;/g, "&");

/** pytest --junitxml (junit_family=xunit1 gives file and line attributes). */
export function parseJunit(file: string, base = ""): TestCase[] {
  if (!existsSync(file)) return [];
  const xml = readFileSync(file, "utf8");
  const out: TestCase[] = [];
  const re = /<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g;
  for (const m of xml.matchAll(re)) {
    const attrs = Object.fromEntries([...m[1]!.matchAll(/(\w+)="([^"]*)"/g)].map((a) => [a[1], unxml(a[2]!)]));
    const body = m[3] ?? "";
    const failure = body.match(/<(failure|error)\b[^>]*?(?:message="([^"]*)")?[^>]*>/);
    const skipped = /<skipped\b/.test(body);
    out.push({
      name: `${attrs.classname ? `${attrs.classname}::` : ""}${attrs.name}`,
      status: failure ? "failed" : skipped ? "skipped" : "passed",
      message: failure ? unxml(failure[2] ?? failure[1]!) : undefined,
      location: attrs.file ? `${base}${attrs.file}${attrs.line ? `:${Number(attrs.line) + 1}` : ""}` : undefined,
      durationMs: attrs.time ? Math.round(Number(attrs.time) * 1000) : undefined,
    });
  }
  return out;
}

interface PwSuite {
  title: string;
  file?: string;
  suites?: PwSuite[];
  specs?: Array<{
    title: string;
    file: string;
    line: number;
    tests: Array<{
      projectName: string;
      status: "expected" | "unexpected" | "skipped" | "flaky";
      results: Array<{ status: string; duration: number; error?: { message?: string }; attachments?: Array<{ name: string; path?: string }> }>;
    }>;
  }>;
}

export function parsePlaywrightJson(file: string, dirPrefix = "frontend/e2e/"): { tests: TestCase[]; attachments: string[] } {
  const tests: TestCase[] = [];
  const attachments: string[] = [];
  if (!existsSync(file)) return { tests, attachments };
  const data = JSON.parse(readFileSync(file, "utf8")) as { suites: PwSuite[]; errors?: Array<{ message: string }> };
  const walk = (s: PwSuite, titles: string[]) => {
    for (const spec of s.specs ?? []) {
      for (const t of spec.tests) {
        const last = t.results[t.results.length - 1];
        for (const r of t.results) for (const a of r.attachments ?? []) if (a.path) attachments.push(a.path);
        tests.push({
          name: `[${t.projectName}] ${[...titles, spec.title].filter(Boolean).join(" › ")}`,
          status: t.status === "unexpected" ? "failed" : t.status === "skipped" ? "skipped" : "passed",
          message: t.status === "unexpected" ? stripAnsi(last?.error?.message ?? "failed").slice(0, 2000) : t.status === "flaky" ? "flaky (passed on retry)" : undefined,
          location: `${dirPrefix}${spec.file}:${spec.line}`,
          durationMs: last?.duration,
        });
      }
    }
    for (const child of s.suites ?? []) walk(child, [...titles, child.title]);
  };
  for (const s of data.suites) walk(s, []);
  for (const e of data.errors ?? []) tests.push({ name: "playwright run", status: "failed", message: stripAnsi(e.message).slice(0, 2000) });
  return { tests, attachments };
}
