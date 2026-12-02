/**
 * Fills the missing values in the repo-root .env from the role key files in .keys/
 * (creating .env from .env.example if needed). Never overwrites a value that is set,
 * and prints variable NAMES only, never values.
 *
 *   tsx scripts/setup-env.ts [--set NAME=value ...]   (--set only for public values)
 */
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { getAddress } from "viem";
import { deriveUnifiedAccount } from "@qorechain/sdk";

const ROOT = resolve(import.meta.dirname, "..");
const ENV = resolve(ROOT, ".env");

function ignored(path: string): boolean {
  try {
    execFileSync("git", ["check-ignore", "-q", path], { cwd: ROOT });
    return true;
  } catch {
    return false;
  }
}

async function role(name: string): Promise<{ evm: string; cosmos: string; privateKey: string; file: string }> {
  const file = `.keys/${name}.json`;
  const k = JSON.parse(readFileSync(resolve(ROOT, file), "utf8")) as { account?: { mnemonic: string; evm: string; cosmos: string } };
  if (!k.account) throw new Error(`${file} has no QoreChain account (run: kage keygen --out ${file})`);
  const acc = await deriveUnifiedAccount(k.account.mnemonic, 0);
  if (acc.evm.toLowerCase() !== k.account.evm.toLowerCase()) throw new Error(`${file}: account does not match its mnemonic`);
  return { evm: getAddress(acc.evm), cosmos: acc.cosmos, privateKey: acc.privateKey, file };
}

async function main(): Promise<void> {
  if (!ignored(".env") || !ignored(".keys/x.json")) throw new Error(".env and .keys/ must be git-ignored before writing (check .gitignore)");
  if (!existsSync(ENV)) {
    copyFileSync(resolve(ROOT, ".env.example"), ENV);
    process.stdout.write("created .env from .env.example\n");
  }
  chmodSync(ENV, 0o600);

  const [deployer, operator, watchtower, agent, user] = await Promise.all(["deployer", "operator", "watchtower", "agent", "user"].map(role));
  const sets = Object.fromEntries(
    process.argv.slice(2).flatMap((a, i, all) => (a === "--set" && all[i + 1]?.includes("=") ? [all[i + 1]!.split(/=(.*)/s).slice(0, 2)] : [])),
  ) as Record<string, string>;
  const apiToken = randomBytes(24).toString("hex");

  const want: Record<string, string> = {
    DIANA_RPC: "https://evm-testnet.qore.host",
    KAGE_CHAIN_ID: "9800",
    DEPLOYER_PRIVATE_KEY: deployer!.privateKey,
    DEMO_USER_ADDRESS: user!.evm,
    OPERATOR_KEYS_FILE: operator!.file,
    OPERATOR_PRIVATE_KEY: operator!.privateKey,
    API_TOKEN: apiToken,
    OPERATOR_API_TOKEN: apiToken,
    WATCHTOWER_ADDRESS: watchtower!.evm,
    WATCHTOWER_KEYS_FILE: watchtower!.file,
    WATCHTOWER_PRIVATE_KEY: watchtower!.privateKey,
    AGENT_KEYS_FILE: agent!.file,
    AGENT_ADDRESS: agent!.cosmos,
    USER_KEYS_FILE: user!.file,
    DEMO_USER_KEYS_FILE: user!.file,
    DEMO_USER_PRIVATE_KEY: user!.privateKey,
    KAGE_KEYS_FILE: user!.file,
    KAGE_PRIVATE_KEY: user!.privateKey,
    KAGE_ACCOUNT_ADDRESS: user!.evm,
    NEXT_PUBLIC_AGENT_ADDRESS: agent!.cosmos,
    DASHBOARD_USER_ADDRESS: "",
    ...sets,
  };

  // A "placeholder" counts as missing: empty, or an all-zero address / block 0.
  const missing = (v: string | undefined) => v === undefined || v === "" || /^0x0{40}$/.test(v) || v === "0";
  const lines = readFileSync(ENV, "utf8").split("\n");
  const seen = new Set<string>();
  const added: string[] = [];
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i]!.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!m || !(m[1]! in want)) continue;
    seen.add(m[1]!);
    if (!missing(m[2]) || !want[m[1]!]) {
      if (want[m[1]!] && !missing(m[2])) kept.push(m[1]!);
      continue;
    }
    lines[i] = `${m[1]}=${want[m[1]!]}`;
    added.push(m[1]!);
  }
  for (const [k, v] of Object.entries(want)) {
    if (seen.has(k)) continue;
    lines.push(`${k}=${v}`);
    if (v) added.push(k);
  }
  writeFileSync(ENV, lines.join("\n").replace(/\n*$/, "\n"), { mode: 0o600 });
  process.stdout.write(`filled: ${added.join(", ") || "(nothing)"}\n`);
  if (kept.length) process.stdout.write(`already set, left unchanged: ${kept.join(", ")}\n`);
  const empty = Object.entries(want).filter(([k]) => missing(readFileSync(ENV, "utf8").match(new RegExp(`^${k}=(.*)$`, "m"))?.[1])).map(([k]) => k);
  if (empty.length) process.stdout.write(`still empty: ${empty.join(", ")}\n`);
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
