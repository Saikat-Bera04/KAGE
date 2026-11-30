/**
 * npm run check: the Build Before Q-Day submission checklist (section E5) as ✓ / ✗.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createPublicClient, http, type Address } from "viem";

const ROOT = resolve(import.meta.dirname, "..");
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");
const exists = (p: string) => existsSync(resolve(ROOT, p));
const green = (s: string) => (process.stdout.isTTY ? `\x1b[32m${s}\x1b[0m` : s);
const red = (s: string) => (process.stdout.isTTY ? `\x1b[31m${s}\x1b[0m` : s);
const dim = (s: string) => (process.stdout.isTTY ? `\x1b[2m${s}\x1b[0m` : s);

let failures = 0;
function report(ok: boolean, label: string, detail = ""): void {
  if (!ok) failures++;
  process.stdout.write(`${ok ? green("✓") : red("✗")} ${label}${detail ? dim(`  ${detail}`) : ""}\n`);
}

/** Anvil's published dev keys: not secrets, used only by the local stack and tests. */
const ANVIL_DEV_KEYS = new Set([
  "ac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  "59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  "5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  "7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
  "2a871d0798f97d79848a013d4936a73bf4cc922c825d33c1cf7073dff6d409c6",
]);

async function main(): Promise<void> {
  process.stdout.write("Kage submission check\n\n");

  // 1. Public repo with an MIT licence
  const license = exists("LICENSE") ? read("LICENSE") : "";
  report(/MIT License/.test(license), "LICENSE is MIT");
  let visibility = "unknown";
  try {
    const remote = execFileSync("git", ["remote", "get-url", "origin"], { cwd: ROOT, encoding: "utf8" }).trim();
    const m = remote.match(/github\.com[/:]([^/]+)\/(.+?)(\.git)?$/);
    if (m) {
      const res = await fetch(`https://api.github.com/repos/${m[1]}/${m[2]}`, {
        headers: { accept: "application/vnd.github+json", "user-agent": "kage-check-submission" },
      });
      visibility = res.status === 200 ? ((await res.json()) as { private: boolean }).private ? "private" : "public" : `HTTP ${res.status} (private or missing)`;
    }
  } catch (err) {
    visibility = `could not check (${err instanceof Error ? err.message : err})`;
  }
  report(visibility === "public", "GitHub repository is public", visibility);

  // 2. README contents
  const readme = exists("README.md") ? read("README.md") : "";
  const video = readme.match(/https?:\/\/(www\.)?(youtube\.com|youtu\.be|vimeo\.com|loom\.com|drive\.google\.com)\/\S+/);
  report(Boolean(video), "README links the demo video", video?.[0] ?? "no YouTube / Vimeo / Loom / Drive link");
  report(/Protocol Builders requirement map/i.test(readme), "README has the Protocol Builders requirement map");
  const txLinks = new Set(readme.match(/explore\.qore\.network\/tx\/0x[0-9a-fA-F]{64}/g) ?? []);
  report(txLinks.size >= 6, "README links at least 6 Diana transactions", `${txLinks.size} found`);

  // 3. Required files
  for (const f of ["THREAT_MODEL.md", "LIMITS.md", "DEPLOYMENTS.md", "featured-image.png"]) {
    report(exists(f), `${f} exists`);
  }
  if (exists("featured-image.png")) {
    const png = readFileSync(resolve(ROOT, "featured-image.png"));
    const w = png.readUInt32BE(16);
    const h = png.readUInt32BE(20);
    report(w === 1200 && h === 630, "featured-image.png is 1200 × 630", `${w} × ${h}`);
  }

  // 4. Deployment exists and has code on Diana
  if (exists("contracts/deployments/diana.json")) {
    const dep = JSON.parse(read("contracts/deployments/diana.json")) as { kageSettlement: Address };
    try {
      const client = createPublicClient({ transport: http(process.env.KAGE_RPC_URL ?? "https://evm-testnet.qore.host") });
      const code = await client.getCode({ address: dep.kageSettlement });
      report(Boolean(code && code !== "0x"), "KageSettlement has code on Diana", dep.kageSettlement);
    } catch (err) {
      report(false, "KageSettlement has code on Diana", `RPC error: ${err instanceof Error ? err.message.split("\n")[0] : err}`);
    }
  } else {
    report(false, "contracts/deployments/diana.json exists", "run the Deploy script");
  }

  // 5. Run logs: one clean honest and one clean attack run on Diana
  const runsDir = resolve(ROOT, "cli/runs");
  const runs = existsSync(runsDir)
    ? readdirSync(runsDir)
        .filter((f) => f.endsWith(".json") && f.includes("-diana-"))
        .map((f) => JSON.parse(readFileSync(resolve(runsDir, f), "utf8")) as { name: string; ok: boolean })
    : [];
  for (const name of ["honest", "attack"]) {
    report(runs.some((r) => r.name === name && r.ok), `cli/runs has a successful Diana ${name} run`);
  }

  // 6. No secrets committed
  const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" }).split("\0").filter(Boolean);
  const badFiles = tracked.filter((f) => /(^|\/)\.env$/.test(f) || /(^|\/)\.env\.(?!example)/.test(f) || f.startsWith(".keys/") || /(^|\/)\.keys\//.test(f));
  report(badFiles.length === 0, "No .env or .keys/ files are committed", badFiles.slice(0, 3).join(", "));
  const leaks: string[] = [];
  const keyAssign = /(PRIVATE_KEY|SECRET|MNEMONIC|privateKey|secretKey|API_KEY)["']?\s*[:=]\s*["']?(0x)?([0-9a-fA-F]{64})\b/g;
  for (const f of tracked) {
    if (/\.(png|jpg|ico|woff2?|lock)$|package-lock\.json$/.test(f)) continue;
    let text: string;
    try {
      text = readFileSync(resolve(ROOT, f), "utf8");
    } catch {
      continue;
    }
    if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(text)) leaks.push(`${f}: PEM private key`);
    for (const m of text.matchAll(keyAssign)) {
      if (!ANVIL_DEV_KEYS.has(m[3]!.toLowerCase()) && !/^0+$/.test(m[3]!)) leaks.push(`${f}: ${m[1]} = ${m[3]!.slice(0, 6)}…`);
    }
    if (f.endsWith(".json") && /"secretKey"\s*:\s*"0x[0-9a-fA-F]{100,}"/.test(text)) leaks.push(`${f}: key file with secretKey`);
  }
  report(leaks.length === 0, "No private keys in tracked files (64-hex key assignments, PEM headers, key files)", leaks.slice(0, 3).join("; "));

  // 7. Team members named in the README
  const team = exists("team.json") ? (JSON.parse(read("team.json")) as { members: string[] }).members : [];
  const missing = team.filter((n) => !readme.includes(n));
  report(team.length > 0 && missing.length === 0, "Every team member (team.json) is named in the README", missing.join(", "));

  process.stdout.write(`\n${failures === 0 ? green("All checks pass.") : red(`${failures} check(s) failing.`)}\n`);
  process.exitCode = failures === 0 ? 0 : 1;
}

void main();
