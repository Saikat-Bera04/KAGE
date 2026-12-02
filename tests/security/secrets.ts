/**
 * Secret scanning shared by stage 0 (tracked files) and stage 8 (logs, run logs,
 * receipts, reports). Values are never printed: findings name the file and the kind.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { relative, resolve } from "node:path";

export const ROOT = resolve(import.meta.dirname, "../..");

/** Anvil's published dev keys: public, used only by the local stack and tests. */
export const ANVIL_DEV_KEYS = new Set([
  "ac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  "59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  "5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  "7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
  "47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a",
  "8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba",
  "92db14e403b83dfe3df233f83dfa3a0d7096f21ca9b0d6d6b8d88b2b4ec1564e",
  "4bbbf85ce3377467afe5d46f804f221813b2bb87f24d81f60f1fcdbf7cbf4356",
  "dbda1821b80551c9d65939329250298aa3472ba22feea921c0cf5d620ea67b97",
  "2a871d0798f97d79848a013d4936a73bf4cc922c825d33c1cf7073dff6d409c6",
]);

/**
 * Paths where 64-hex values are expected and public: the spec's test vectors, test
 * fixtures and test files, mock data, and chain records (tx hashes, deploy artefacts,
 * run logs, receipts, reports).
 */
const HEX_ALLOWED_PATHS: RegExp[] = [
  /^spec\/vectors\//,
  /(^|\/)(test|tests|__snapshots__|fixtures|e2e)\//,
  /\.test\.(ts|js|py)$|(^|\/)test_[^/]+\.py$|\.t\.sol$|\.spec\.ts$/,
  /\.mock\.ts$/,
  /^cli\/runs\//,
  /^contracts\/(deployments|broadcast)\//,
  /^(README|DEPLOYMENTS)\.md$/,
  /^test-report\.(md|json)$/,
];

const HEX64 = /(?<![0-9a-fA-Fx])(?:0x)?([0-9a-fA-F]{64})(?![0-9a-fA-F])/g;
const PEM = /-----BEGIN [A-Z ]*PRIVATE KEY-----/;
const BINARY = /\.(png|jpe?g|gif|ico|webp|mp4|webm|woff2?|ttf|otf|pdf|zip|gz)$/i;

export interface Finding {
  file: string;
  kind: string;
  line?: number;
}

/** Low-entropy constants (0x00…01, 0xdead…) are not secrets. */
function lowEntropy(hex: string): boolean {
  return new Set(hex.toLowerCase()).size <= 4;
}

/** Values that are public by construction: anything in spec/vectors (typehashes, test hashes). */
function vectorValues(): Set<string> {
  const out = new Set<string>();
  const dir = resolve(ROOT, "spec/vectors");
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir)) {
    for (const m of readFileSync(resolve(dir, f), "utf8").matchAll(HEX64)) out.add(m[1]!.toLowerCase());
  }
  return out;
}

export function trackedFiles(): string[] {
  return execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" }).split("\0").filter(Boolean);
}

/** Stage 0 secrets gate over `git ls-files`. */
export function scanTracked(files = trackedFiles()): Finding[] {
  const findings: Finding[] = [];
  const publicHex = vectorValues();
  for (const f of files) {
    if (/(^|\/)\.env$/.test(f) || /(^|\/)\.env\.(?!example$)/.test(f)) findings.push({ file: f, kind: ".env file is tracked" });
    if (/(^|\/)\.keys\//.test(f)) findings.push({ file: f, kind: "file under .keys/ is tracked" });
    if (BINARY.test(f) || /package-lock\.json$/.test(f)) continue;
    const abs = resolve(ROOT, f);
    if (!existsSync(abs) || statSync(abs).isDirectory() || statSync(abs).size > 5_000_000) continue;
    const text = readFileSync(abs, "utf8");
    if (PEM.test(text)) findings.push({ file: f, kind: "PEM private key header" });
    if (/"secretKey"\s*:\s*"0x[0-9a-fA-F]{100,}"/.test(text)) findings.push({ file: f, kind: "key file with secretKey" });
    if (HEX_ALLOWED_PATHS.some((re) => re.test(f))) continue;
    const lines = text.split("\n");
    lines.forEach((line, i) => {
      for (const m of line.matchAll(HEX64)) {
        const v = m[1]!.toLowerCase();
        if (ANVIL_DEV_KEYS.has(v) || lowEntropy(v) || publicHex.has(v)) continue;
        findings.push({ file: f, kind: "64-hex string outside spec/vectors and test fixtures", line: i + 1 });
      }
    });
  }
  return findings;
}

export interface KnownSecret {
  /** Where it came from, e.g. ".env OPERATOR_PRIVATE_KEY" (never the value). */
  source: string;
  needle: string;
}

const SECRET_VAR = /(PRIVATE_KEY|SECRET|MNEMONIC|API_KEY|API_TOKEN|_TOKEN)$/;

function parseEnvFile(path: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!existsSync(path)) return out;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    out[m[1]!] = m[2]!.replace(/^["']|["']$/g, "");
  }
  return out;
}

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = resolve(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

/**
 * Secret values this machine actually holds: the secret-looking variables in .env and
 * process.env, and a slice of every ML-DSA / ML-KEM secret key under .keys/. Key slices
 * start at byte 32 and 200, past the parts of a secret key that repeat the public key.
 */
export function knownSecrets(): KnownSecret[] {
  const out: KnownSecret[] = [];
  const add = (source: string, value: string | undefined) => {
    if (!value) return;
    const v = value.trim().replace(/^0x/i, "");
    if (v.length < 12 || lowEntropy(v) || ANVIL_DEV_KEYS.has(v.toLowerCase())) return;
    if (["local-demo-token", "changeme", "test-token"].includes(v)) return;
    out.push({ source, needle: v.toLowerCase() });
  };
  const dot = parseEnvFile(resolve(ROOT, ".env"));
  for (const [k, v] of Object.entries(dot)) if (SECRET_VAR.test(k)) add(`.env ${k}`, v);
  // Only the project's own variables (named in .env.example), not the whole shell env.
  const known = parseEnvFile(resolve(ROOT, ".env.example"));
  for (const [k, v] of Object.entries(process.env)) if (k in known && SECRET_VAR.test(k) && !(k in dot)) add(`env ${k}`, v);
  for (const file of walk(resolve(ROOT, ".keys")).filter((f) => f.endsWith(".json"))) {
    try {
      const k = JSON.parse(readFileSync(file, "utf8")) as { dsa?: { secretKey?: string }; kem?: { secretKey?: string } };
      for (const [alg, sk] of [["dsa", k.dsa?.secretKey], ["kem", k.kem?.secretKey]] as const) {
        if (!sk) continue;
        const hex = sk.replace(/^0x/, "");
        for (const off of [64, 400]) if (hex.length > off + 64) add(`${relative(ROOT, file)} ${alg}.secretKey`, hex.slice(off, off + 64));
      }
    } catch {
      /* not a key file */
    }
  }
  return out;
}

/** Searches files (case-insensitive hex) for any known secret. */
export function scanForKnownSecrets(files: string[], secrets = knownSecrets()): Finding[] {
  const findings: Finding[] = [];
  for (const f of files) {
    if (!existsSync(f) || BINARY.test(f) || statSync(f).isDirectory()) continue;
    const text = readFileSync(f, "utf8").toLowerCase();
    for (const s of secrets) if (text.includes(s.needle)) findings.push({ file: relative(ROOT, f), kind: `contains ${s.source}` });
  }
  return findings;
}

export { walk as listFiles };
