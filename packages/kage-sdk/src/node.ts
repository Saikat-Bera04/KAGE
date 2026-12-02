import { chmod, readFile, writeFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fromHexBytes, toHexBytes } from "./encoding.js";
import { KageValidationError, NotReadyError } from "./errors.js";
import type { Hex, KeyBundle } from "./types.js";
import type { RoleAccountInfo } from "./account.js";

export * from "./account.js";

export interface SerializedKeyFile {
  version: 1;
  alg: {
    dsa: "ML-DSA-87";
    kem: "ML-KEM-1024";
  };
  dsa: {
    publicKey: Hex;
    secretKey: Hex;
  };
  kem: {
    publicKey: Hex;
    secretKey: Hex;
  };
  /**
   * The QoreChain account (secret mnemonic, m/44'/60'/0'/0/0) whose ML-DSA-87 key
   * `dsa` is. Present in role key files from `kage keygen`; absent in PQ-only files.
   */
  account?: RoleAccountInfo;
}

export function serializeKeyBundle(bundle: KeyBundle): SerializedKeyFile {
  return {
    version: 1,
    alg: { dsa: "ML-DSA-87", kem: "ML-KEM-1024" },
    dsa: {
      publicKey: toHexBytes(bundle.dsa.publicKey.bytes),
      secretKey: toHexBytes(bundle.dsa.secretKey.bytes),
    },
    kem: {
      publicKey: toHexBytes(bundle.kem.publicKey.bytes),
      secretKey: toHexBytes(bundle.kem.secretKey.bytes),
    },
  };
}

export function deserializeKeyBundle(raw: SerializedKeyFile): KeyBundle {
  const dsaPk = fromHexBytes(raw.dsa.publicKey);
  const kemPk = fromHexBytes(raw.kem.publicKey);
  return {
    dsa: {
      publicKey: { alg: "ML-DSA-87", bytes: dsaPk },
      secretKey: {
        alg: "ML-DSA-87",
        bytes: fromHexBytes(raw.dsa.secretKey),
        publicKey: dsaPk,
      },
    },
    kem: {
      publicKey: { alg: "ML-KEM-1024", bytes: kemPk },
      secretKey: {
        alg: "ML-KEM-1024",
        bytes: fromHexBytes(raw.kem.secretKey),
        publicKey: kemPk,
      },
    },
  };
}

export async function saveKeyFile(
  filePath: string,
  bundle: KeyBundle,
  opts?: { force?: boolean; account?: RoleAccountInfo },
): Promise<string> {
  const absPath = resolve(filePath);
  if (!opts?.force && existsSync(absPath)) {
    throw new KageValidationError(
      `Key file already exists at ${absPath}`,
      "out",
      "Pass --force to overwrite the existing key file.",
    );
  }
  const data: SerializedKeyFile = { ...serializeKeyBundle(bundle), ...(opts?.account ? { account: opts.account } : {}) };
  const json = JSON.stringify(data, null, 2) + "\n";
  await writeFile(absPath, json, { mode: 0o600 });
  await chmod(absPath, 0o600);
  return absPath;
}

export async function loadKeyFile(filePath: string): Promise<KeyBundle> {
  const absPath = resolve(filePath);
  if (!existsSync(absPath)) {
    throw new NotReadyError(
      `Key file not found: ${absPath}`,
      "Run `kage keygen` to create a post-quantum key pair.",
    );
  }
  const content = await readFile(absPath, "utf8");
  const parsed = JSON.parse(content) as SerializedKeyFile;
  return deserializeKeyBundle(parsed);
}

/** The QoreChain account stored in a role key file, or null for a PQ-only file. */
export async function loadKeyFileAccount(filePath: string): Promise<RoleAccountInfo | null> {
  const parsed = JSON.parse(await readFile(resolve(filePath), "utf8")) as SerializedKeyFile;
  return parsed.account ?? null;
}

export function loadDotEnv(cwd: string = process.cwd()): Record<string, string> {
  const envPath = resolve(cwd, ".env");
  const result: Record<string, string> = {};
  if (!existsSync(envPath)) return result;

  const lines = readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    result[key] = val;
  }
  return result;
}
