/**
 * Stage 6: frontend build (6a), landing page (6b), accessibility (6c) — gates — then the
 * dashboard in mock mode (6d) and live against the stage 5 stack (6e), recorded only.
 */
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { basename, resolve } from "node:path";
import { parsePlaywrightJson } from "../lib/parsers.js";
import { killTree, startDaemon, stripAnsi, waitHealth, type Daemon } from "../lib/proc.js";
import { ROOT, type Stage, type StageCtx } from "../lib/stage.js";
import { ensureDir, P, tail } from "../lib/tools.js";
import { readState, serviceUrl, startServiceAndWait, stopService, type StackState } from "../local-stack.js";

const MOCK_PORT = 3100;
const LIVE_PORT = 3101;
const NEXT_BIN = resolve(ROOT, "node_modules/next/dist/bin/next");
const PW_BIN = resolve(ROOT, "node_modules/@playwright/test/cli.js");
const PW_BIN_ALT = resolve(P.frontend, "node_modules/@playwright/test/cli.js");

function liveEnv(s: StackState): Record<string, string> {
  return {
    NEXT_PUBLIC_KAGE_MODE: "live",
    NEXT_PUBLIC_CHAIN_ID: "9800",
    NEXT_PUBLIC_EVM_RPC: s.rpcUrl,
    NEXT_PUBLIC_SETTLEMENT_ADDRESS: s.deployment.kageSettlement,
    NEXT_PUBLIC_MOCK_USDC_ADDRESS: s.deployment.mockUsdc,
    NEXT_PUBLIC_DEPLOY_BLOCK: String(s.deployment.blockNumber),
    NEXT_PUBLIC_EXPLORER_URL: "",
    NEXT_PUBLIC_OPERATOR_URL: "http://localhost:8787",
    NEXT_PUBLIC_WATCHTOWER_URL: "http://localhost:8788",
    NEXT_PUBLIC_AGENT_URL: "http://localhost:8789",
    NEXT_PUBLIC_RECIPIENT_LABELS: "0xa11ce00000000000000000000000000000000001=Supplier A,0xb0b0000000000000000000000000000000000002=Supplier B",
  };
}

async function build(ctx: StageCtx, label: string, distDir: string, env: Record<string, string>) {
  return ctx.exec(`next build ${label}`, process.execPath, [NEXT_BIN, "build"], {
    cwd: P.frontend,
    env: { NEXT_DIST_DIR: distDir, NEXT_TELEMETRY_DISABLED: "1", ...env },
    timeoutMs: 360_000,
    quiet: true,
    logFile: resolve(ctx.dir, `next-build-${label}.log`),
  });
}

async function serve(ctx: StageCtx, label: string, distDir: string, port: number, env: Record<string, string>): Promise<Daemon> {
  const d = startDaemon(`next-${label}`, process.execPath, [NEXT_BIN, "start", "-p", String(port)], {
    cwd: P.frontend,
    env: { NEXT_DIST_DIR: distDir, NEXT_TELEMETRY_DISABLED: "1", ...env },
    logFile: resolve(ctx.dir, `next-start-${label}.log`),
  });
  await waitHealth(`http://localhost:${port}/`, 60_000, "<html");
  return d;
}

/** Runs one Playwright invocation and records its tests (optionally as non-gating). */
async function playwright(ctx: StageCtx, label: string, args: string[], opts: { gate: boolean; env?: Record<string, string>; timeoutMs?: number }) {
  const out = ensureDir(resolve(ctx.dir, `pw-${label}`));
  const json = resolve(out, "results.json");
  rmSync(json, { force: true });
  const bin = existsSync(PW_BIN) ? PW_BIN : PW_BIN_ALT;
  const r = await ctx.exec(`playwright ${label}`, process.execPath, [bin, "test", ...args, "--reporter=list,json"], {
    cwd: P.frontend,
    env: { PW_OUTPUT_DIR: out, PW_JSON: json, PLAYWRIGHT_JSON_OUTPUT_NAME: json, PW_CHANNEL: process.env.PW_CHANNEL, ...(ctx.flags.ci ? { CI: "1" } : {}), ...opts.env },
    timeoutMs: opts.timeoutMs ?? 300_000,
    logFile: resolve(ctx.dir, `playwright-${label}.log`),
  });
  const { tests, attachments } = parsePlaywrightJson(json);
  ctx.addMany(tests.map((t) => ({ ...t, name: `${label}: ${t.name}`, gate: opts.gate })), { echoPassed: true });
  if (tests.length === 0) {
    ctx.add({ name: `${label}: playwright ran`, status: "failed", message: tail(r.output, 15), gate: opts.gate });
  }
  // Screenshots, traces, axe JSON, diffs: copied next to the report.
  const keep = ensureDir(resolve(ctx.dir, "artefacts", label));
  for (const a of attachments) {
    if (!existsSync(a)) continue;
    const dest = resolve(keep, `${basename(resolve(a, ".."))}-${basename(a)}`);
    cpSync(a, dest);
    ctx.artefact(dest);
  }
  ctx.artefact(resolve(ctx.dir, `playwright-${label}.log`));
  return r;
}

/** Bundled Chromium if it launches, else the system Google Chrome (PW_CHANNEL=chrome). */
async function pickBrowser(ctx: StageCtx): Promise<void> {
  if (process.env.PW_CHANNEL) return;
  const probe = (opts: string) =>
    ctx.exec("playwright", process.execPath, ["-e", `require('@playwright/test').chromium.launch(${opts}).then((b) => b.close()).then(() => console.log('launched'))`], { cwd: P.frontend, quiet: true, timeoutMs: 60_000 });
  if ((await probe("")).stdout.includes("launched")) return;
  if ((await probe("{ channel: 'chrome' }")).stdout.includes("launched")) {
    process.env.PW_CHANNEL = "chrome";
    ctx.note("Playwright's bundled Chromium is not installed: stage 6 runs on the system Google Chrome (PW_CHANNEL=chrome).");
  }
}

export const stage6: Stage = {
  id: 6,
  name: "Frontend",
  gate: true,
  timeoutMs: 8 * 60_000 + 4 * 60_000, // 8 min for 6a–6d, plus the live 30 s window in 6e
  async run(ctx) {
    ensureDir(ctx.dir);
    const daemons: Daemon[] = [];
    let ctl: Server | null = null;
    try {
      await pickBrowser(ctx);
      // 6a. Build
      const tc = await ctx.exec("tsc frontend", "npm", ["run", "typecheck", "-w", "kage-frontend"], { cwd: ROOT, timeoutMs: 180_000 });
      ctx.check("6a npm run typecheck -w frontend", tc.code === 0, tail(tc.output));
      const b = await build(ctx, "mock", ".next", { NEXT_PUBLIC_KAGE_MODE: "mock" });
      ctx.artefact(resolve(ctx.dir, "next-build-mock.log"));
      const out = stripAnsi(b.output);
      ctx.check("6a npm run build -w frontend (mock mode)", b.code === 0, tail(out, 20));
      ctx.check("6a build: no type errors", !/Type error|Failed to compile/.test(out), out.match(/Type error.*$/m)?.[0]);
      ctx.check("6a build: no hydration warnings", !/hydrat/i.test(out), out.match(/.*hydrat.*$/im)?.[0]);
      const row = out.split("\n").find((l) => /^\s*[┌├└]\s*○?\s*\/\s/.test(l) || /^[┌├└] [○ƒ●] \/ /.test(l));
      const kb = row ? Number(row.trim().split(/\s+/).slice(-2)[0]) : NaN;
      ctx.metric("landing page first-load JS", Number.isFinite(kb) ? `${kb} kB (budget 120 kB)` : "n/a");
      ctx.check(`6a landing page first-load JS < 120 kB (${Number.isFinite(kb) ? `${kb} kB` : "not found"})`, kb < 120);
      if (b.code !== 0) return;

      daemons.push(await serve(ctx, "mock", ".next", MOCK_PORT, { NEXT_PUBLIC_KAGE_MODE: "mock" }));

      // 6b. Landing page at three viewports + reduced motion. 6c. Accessibility.
      await playwright(ctx, "6b landing", ["landing.spec.ts", "--project=desktop-1563", "--project=tablet-900", "--project=phone-390", "--project=reduced-motion"], { gate: true });
      await playwright(ctx, "6c a11y", ["landing-a11y.spec.ts", "--project=desktop-1563"], { gate: true });
      // 6d. Dashboard, mock mode (recorded, not a gate).
      await playwright(ctx, "6d dashboard-mock", ["dashboard-mock.spec.ts", "--project=dashboard-mock"], { gate: false });

      // 6e. Live mode against the stage 5 stack (recorded, not a gate).
      const s = readState();
      if (!s) {
        ctx.skip("6e dashboard-live", "the local stack is not up (run stage 5 first, or npm run stack:up)");
        return;
      }
      const lb = await build(ctx, "live", ".next-live", liveEnv(s));
      ctx.artefact(resolve(ctx.dir, "next-build-live.log"));
      if (!ctx.soft("6e build the dashboard in live mode (.next-live)", lb.code === 0, tail(lb.output, 15))) return;
      daemons.push(await serve(ctx, "live", ".next-live", LIVE_PORT, liveEnv(s)));

      // A tiny control endpoint so the spec can stop / start the watchtower.
      ctl = createServer((req, res) => {
        const done = (ok: boolean, msg = "") => {
          res.writeHead(ok ? 200 : 500, { "content-type": "application/json" });
          res.end(JSON.stringify({ ok, msg }));
        };
        if (req.method === "POST" && req.url === "/stop-watchtower") stopService("watchtower").then(() => done(true), (e: Error) => done(false, e.message));
        else if (req.method === "POST" && req.url === "/start-watchtower") startServiceAndWait("watchtower").then(() => done(true), (e: Error) => done(false, e.message));
        else done(false, "unknown");
      });
      await new Promise<void>((r) => ctl!.listen(0, "127.0.0.1", () => r()));
      const port = (ctl.address() as { port: number }).port;
      await playwright(ctx, "6e dashboard-live", ["dashboard-live.spec.ts", "--project=dashboard-live"], {
        gate: false,
        timeoutMs: 420_000,
        env: { LIVE_OPERATOR_URL: serviceUrl("operator"), LIVE_STACK_CTL: `http://127.0.0.1:${port}` },
      });
      // The watchtower must be back for stage 7.
      await startServiceAndWait("watchtower").catch(() => undefined);
    } finally {
      ctl?.close();
      for (const d of daemons) await killTree(d.pid, 5000);
      mkdirSync(ctx.dir, { recursive: true });
    }
  },
};
