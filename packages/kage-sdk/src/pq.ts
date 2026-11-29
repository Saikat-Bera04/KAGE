import { encodeAbiParameters, hexToBytes, keccak256, bytesToHex } from "viem";
import {
  qoreBuildOpenEvmWindowMsg,
  qoreDsaSign,
  qoreDsaVerify,
  qoreEnsurePqcRegistered,
  qoreFetchEvmWindow,
  qoreFetchPqcStatus,
  qoreGenerateDsaKeypair,
  type EvmWindow,
  type PqcStatus,
} from "./adapters/qorechain.js";
import { qoreSealGenerateKeys } from "./adapters/qoreseal.js";
import {
  DIANA_DEFAULT_REST,
  ML_DSA_87_PUBLIC_KEY_LENGTH,
  ML_DSA_87_SECRET_KEY_LENGTH,
  ML_DSA_87_SIGNATURE_LENGTH,
} from "./constants.js";
import { fromHexBytes } from "./encoding.js";
import { KageNetworkError, KageSignatureError } from "./errors.js";
import type {
  Hex,
  KeyBundle,
  PqMode,
  PqPublicKey,
  PqSecretKey,
  PqSignature,
} from "./types.js";

let configuredPqMode: PqMode | undefined;

export function setPqMode(mode: PqMode): void {
  configuredPqMode = mode;
}

export function getPqMode(): PqMode {
  if (configuredPqMode) return configuredPqMode;
  if (typeof process !== "undefined" && process.env?.PQ_MODE === "mock") {
    return "mock";
  }
  return "real";
}

function toDigestHex(digest: Hex | Uint8Array): Hex {
  const bytes = typeof digest === "string" ? fromHexBytes(digest) : digest;
  if (bytes.length !== 32) {
    throw new KageSignatureError(
      `Invalid digest length: expected 32 bytes, got ${bytes.length}`,
    );
  }
  return typeof digest === "string"
    ? (digest.toLowerCase() as Hex)
    : bytesToHex(bytes);
}

export function mockSign(
  digest: Hex | Uint8Array,
  publicKey: PqPublicKey | Uint8Array,
): PqSignature {
  const pkBytes = publicKey instanceof Uint8Array ? publicKey : publicKey.bytes;
  if (pkBytes.length !== ML_DSA_87_PUBLIC_KEY_LENGTH) {
    throw new KageSignatureError(
      `Invalid ML-DSA-87 public key length for mockSign: expected ${ML_DSA_87_PUBLIC_KEY_LENGTH}, got ${pkBytes.length}`,
    );
  }
  const digestHex = toDigestHex(digest);
  const pubKeyHash = keccak256(pkBytes);
  const tag = keccak256(
    encodeAbiParameters(
      [{ type: "bytes32" }, { type: "bytes32" }],
      [pubKeyHash, digestHex],
    ),
  );
  const bytes = new Uint8Array(ML_DSA_87_SIGNATURE_LENGTH);
  bytes.set(hexToBytes(tag), 0);
  return {
    alg: "ML-DSA-87",
    bytes,
  };
}

export function mockVerify(
  digest: Hex | Uint8Array,
  signature: PqSignature | Uint8Array,
  publicKey: PqPublicKey | Uint8Array,
): boolean {
  const pkBytes = publicKey instanceof Uint8Array ? publicKey : publicKey.bytes;
  const sigBytes = signature instanceof Uint8Array ? signature : signature.bytes;
  if (
    pkBytes.length !== ML_DSA_87_PUBLIC_KEY_LENGTH ||
    sigBytes.length !== ML_DSA_87_SIGNATURE_LENGTH
  ) {
    return false;
  }
  let digestHex: Hex;
  try {
    digestHex = toDigestHex(digest);
  } catch {
    return false;
  }
  const pubKeyHash = keccak256(pkBytes);
  const expectedTag = hexToBytes(
    keccak256(
      encodeAbiParameters(
        [{ type: "bytes32" }, { type: "bytes32" }],
        [pubKeyHash, digestHex],
      ),
    ),
  );
  for (let i = 0; i < 32; i++) {
    if (sigBytes[i] !== expectedTag[i]) return false;
  }
  for (let i = 32; i < ML_DSA_87_SIGNATURE_LENGTH; i++) {
    if (sigBytes[i] !== 0) return false;
  }
  return true;
}

export async function generateKeys(): Promise<KeyBundle> {
  const dsa = qoreGenerateDsaKeypair();
  const kem = qoreSealGenerateKeys();

  return {
    dsa: {
      publicKey: { alg: "ML-DSA-87", bytes: dsa.publicKey },
      secretKey: {
        alg: "ML-DSA-87",
        bytes: dsa.secretKey,
        publicKey: dsa.publicKey,
      },
    },
    kem: {
      publicKey: { alg: "ML-KEM-1024", bytes: kem.mlkemPublicKey },
      secretKey: {
        alg: "ML-KEM-1024",
        bytes: kem.mlkemSecretKey,
        publicKey: kem.mlkemPublicKey,
      },
    },
  };
}

export function sign(
  digest: Hex | Uint8Array,
  secretKey: PqSecretKey | Uint8Array,
  opts?: {
    hedged?: boolean;
    mode?: PqMode;
    publicKey?: PqPublicKey | Uint8Array;
  },
): PqSignature {
  const mode = opts?.mode ?? getPqMode();
  if (mode === "mock") {
    const pubKey =
      opts?.publicKey ??
      (secretKey instanceof Uint8Array ? undefined : secretKey.publicKey);
    if (!pubKey) {
      throw new KageSignatureError(
        "Mock signing requires a publicKey on PqSecretKey or opts.publicKey",
        "Pass a KeyBundle/PqSecretKey from generateKeys() or loadKeyFile().",
      );
    }
    return mockSign(digest, pubKey);
  }

  const skBytes = secretKey instanceof Uint8Array ? secretKey : secretKey.bytes;
  if (skBytes.length !== ML_DSA_87_SECRET_KEY_LENGTH) {
    throw new KageSignatureError(
      `Invalid ML-DSA-87 secret key length: expected ${ML_DSA_87_SECRET_KEY_LENGTH}, got ${skBytes.length}`,
      "Regenerate keys with `kage keygen`.",
    );
  }
  const msgBytes = typeof digest === "string" ? fromHexBytes(digest) : digest;
  const sigBytes = qoreDsaSign(skBytes, msgBytes, opts);
  return {
    alg: "ML-DSA-87",
    bytes: sigBytes,
  };
}

export function verify(
  digest: Hex | Uint8Array,
  signature: PqSignature | Uint8Array,
  publicKey: PqPublicKey | Uint8Array,
  opts?: { mode?: PqMode },
): boolean {
  const mode = opts?.mode ?? getPqMode();
  if (mode === "mock") {
    return mockVerify(digest, signature, publicKey);
  }

  const pkBytes = publicKey instanceof Uint8Array ? publicKey : publicKey.bytes;
  const sigBytes = signature instanceof Uint8Array ? signature : signature.bytes;
  if (
    pkBytes.length !== ML_DSA_87_PUBLIC_KEY_LENGTH ||
    sigBytes.length !== ML_DSA_87_SIGNATURE_LENGTH
  ) {
    return false;
  }
  const msgBytes = typeof digest === "string" ? fromHexBytes(digest) : digest;
  return qoreDsaVerify(pkBytes, msgBytes, sigBytes);
}

export async function keyStatus(
  address: string,
  opts?: { restUrl?: string; fetch?: typeof globalThis.fetch },
): Promise<"registered" | "not-registered"> {
  const rest = opts?.restUrl ?? DIANA_DEFAULT_REST;
  try {
    const status: PqcStatus = await qoreFetchPqcStatus({
      rest,
      address,
      fetch: opts?.fetch,
    });
    return status.registered ? "registered" : "not-registered";
  } catch (err) {
    throw new KageNetworkError(
      `Failed to check PQ key status for ${address}: ${err instanceof Error ? err.message : String(err)}`,
      "Check your network connection and REST endpoint.",
    );
  }
}

export async function registerKey(
  txClient: Parameters<typeof qoreEnsurePqcRegistered>[0],
  opts: Parameters<typeof qoreEnsurePqcRegistered>[1],
) {
  return qoreEnsurePqcRegistered(txClient, opts);
}

export async function getEvmWindowStatus(
  address: string,
  opts?: { restUrl?: string; fetch?: typeof globalThis.fetch },
): Promise<EvmWindow> {
  const rest = opts?.restUrl ?? DIANA_DEFAULT_REST;
  try {
    return await qoreFetchEvmWindow({
      rest,
      address,
      fetch: opts?.fetch,
    });
  } catch (err) {
    throw new KageNetworkError(
      `Failed to check EVM authorization window for ${address}: ${err instanceof Error ? err.message : String(err)}`,
      "Check your network connection and REST endpoint.",
    );
  }
}

export async function ensureEvmWindow(opts: {
  address: string;
  restUrl?: string;
  fetch?: typeof globalThis.fetch;
  openWindow?: (msg: ReturnType<typeof qoreBuildOpenEvmWindowMsg>) => Promise<unknown>;
  windowParams?: Parameters<typeof qoreBuildOpenEvmWindowMsg>[0];
}): Promise<EvmWindow> {
  const current = await getEvmWindowStatus(opts.address, {
    restUrl: opts.restUrl,
    fetch: opts.fetch,
  });

  if (current.found && current.live) {
    return current;
  }

  if (opts.openWindow && opts.windowParams) {
    const msg = qoreBuildOpenEvmWindowMsg(opts.windowParams);
    await opts.openWindow(msg);
    return getEvmWindowStatus(opts.address, {
      restUrl: opts.restUrl,
      fetch: opts.fetch,
    });
  }

  return current;
}
