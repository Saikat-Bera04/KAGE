'use strict';

var chunkIZPIKV7U_cjs = require('./chunk-IZPIKV7U.cjs');
var promises = require('fs/promises');
var fs = require('fs');
var path = require('path');

function serializeKeyBundle(bundle) {
  return {
    version: 1,
    alg: { dsa: "ML-DSA-87", kem: "ML-KEM-1024" },
    dsa: {
      publicKey: chunkIZPIKV7U_cjs.toHexBytes(bundle.dsa.publicKey.bytes),
      secretKey: chunkIZPIKV7U_cjs.toHexBytes(bundle.dsa.secretKey.bytes)
    },
    kem: {
      publicKey: chunkIZPIKV7U_cjs.toHexBytes(bundle.kem.publicKey.bytes),
      secretKey: chunkIZPIKV7U_cjs.toHexBytes(bundle.kem.secretKey.bytes)
    }
  };
}
function deserializeKeyBundle(raw) {
  const dsaPk = chunkIZPIKV7U_cjs.fromHexBytes(raw.dsa.publicKey);
  const kemPk = chunkIZPIKV7U_cjs.fromHexBytes(raw.kem.publicKey);
  return {
    dsa: {
      publicKey: { alg: "ML-DSA-87", bytes: dsaPk },
      secretKey: {
        alg: "ML-DSA-87",
        bytes: chunkIZPIKV7U_cjs.fromHexBytes(raw.dsa.secretKey),
        publicKey: dsaPk
      }
    },
    kem: {
      publicKey: { alg: "ML-KEM-1024", bytes: kemPk },
      secretKey: {
        alg: "ML-KEM-1024",
        bytes: chunkIZPIKV7U_cjs.fromHexBytes(raw.kem.secretKey),
        publicKey: kemPk
      }
    }
  };
}
async function saveKeyFile(filePath, bundle, opts) {
  const absPath = path.resolve(filePath);
  if (!opts?.force && fs.existsSync(absPath)) {
    throw new chunkIZPIKV7U_cjs.KageValidationError(
      `Key file already exists at ${absPath}`,
      "out",
      "Pass --force to overwrite the existing key file."
    );
  }
  const json = JSON.stringify(serializeKeyBundle(bundle), null, 2) + "\n";
  await promises.writeFile(absPath, json, { mode: 384 });
  await promises.chmod(absPath, 384);
  return absPath;
}
async function loadKeyFile(filePath) {
  const absPath = path.resolve(filePath);
  if (!fs.existsSync(absPath)) {
    throw new chunkIZPIKV7U_cjs.NotReadyError(
      `Key file not found: ${absPath}`,
      "Run `kage keygen` to create a post-quantum key pair."
    );
  }
  const content = await promises.readFile(absPath, "utf8");
  const parsed = JSON.parse(content);
  return deserializeKeyBundle(parsed);
}
function loadDotEnv(cwd = process.cwd()) {
  const envPath = path.resolve(cwd, ".env");
  const result = {};
  if (!fs.existsSync(envPath)) return result;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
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

exports.deserializeKeyBundle = deserializeKeyBundle;
exports.loadDotEnv = loadDotEnv;
exports.loadKeyFile = loadKeyFile;
exports.saveKeyFile = saveKeyFile;
exports.serializeKeyBundle = serializeKeyBundle;
//# sourceMappingURL=node.cjs.map
//# sourceMappingURL=node.cjs.map