import { toHexBytes, fromHexBytes, KageValidationError, NotReadyError } from './chunk-KHDEGI56.js';
import { writeFile, chmod, readFile } from 'fs/promises';
import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';

function serializeKeyBundle(bundle) {
  return {
    version: 1,
    alg: { dsa: "ML-DSA-87", kem: "ML-KEM-1024" },
    dsa: {
      publicKey: toHexBytes(bundle.dsa.publicKey.bytes),
      secretKey: toHexBytes(bundle.dsa.secretKey.bytes)
    },
    kem: {
      publicKey: toHexBytes(bundle.kem.publicKey.bytes),
      secretKey: toHexBytes(bundle.kem.secretKey.bytes)
    }
  };
}
function deserializeKeyBundle(raw) {
  const dsaPk = fromHexBytes(raw.dsa.publicKey);
  const kemPk = fromHexBytes(raw.kem.publicKey);
  return {
    dsa: {
      publicKey: { alg: "ML-DSA-87", bytes: dsaPk },
      secretKey: {
        alg: "ML-DSA-87",
        bytes: fromHexBytes(raw.dsa.secretKey),
        publicKey: dsaPk
      }
    },
    kem: {
      publicKey: { alg: "ML-KEM-1024", bytes: kemPk },
      secretKey: {
        alg: "ML-KEM-1024",
        bytes: fromHexBytes(raw.kem.secretKey),
        publicKey: kemPk
      }
    }
  };
}
async function saveKeyFile(filePath, bundle, opts) {
  const absPath = resolve(filePath);
  if (!opts?.force && existsSync(absPath)) {
    throw new KageValidationError(
      `Key file already exists at ${absPath}`,
      "out",
      "Pass --force to overwrite the existing key file."
    );
  }
  const json = JSON.stringify(serializeKeyBundle(bundle), null, 2) + "\n";
  await writeFile(absPath, json, { mode: 384 });
  await chmod(absPath, 384);
  return absPath;
}
async function loadKeyFile(filePath) {
  const absPath = resolve(filePath);
  if (!existsSync(absPath)) {
    throw new NotReadyError(
      `Key file not found: ${absPath}`,
      "Run `kage keygen` to create a post-quantum key pair."
    );
  }
  const content = await readFile(absPath, "utf8");
  const parsed = JSON.parse(content);
  return deserializeKeyBundle(parsed);
}
function loadDotEnv(cwd = process.cwd()) {
  const envPath = resolve(cwd, ".env");
  const result = {};
  if (!existsSync(envPath)) return result;
  const lines = readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (val.startsWith('"') && val.endsWith('"') || val.startsWith("'") && val.endsWith("'")) {
      val = val.slice(1, -1);
    }
    result[key] = val;
  }
  return result;
}

export { deserializeKeyBundle, loadDotEnv, loadKeyFile, saveKeyFile, serializeKeyBundle };
//# sourceMappingURL=node.js.map
//# sourceMappingURL=node.js.map