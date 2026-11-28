import { keccak256 } from "viem";
import {
  isQoreSealError,
  qoreSealDecrypt,
  qoreSealEncrypt,
} from "./adapters/qoreseal.js";
import {
  DIANA_COSMOS_CHAIN_ID,
  ML_KEM_1024_PUBLIC_KEY_LENGTH,
  ML_KEM_1024_SECRET_KEY_LENGTH,
  QORESEA_PURPOSE_BATCH,
  QORESEA_PURPOSE_TASK,
} from "./constants.js";
import { KageSealError } from "./errors.js";
import type { Hex, KemPublicKey, KemSecretKey, SealedEnvelope } from "./types.js";

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export async function sealFor(
  members: KemPublicKey[],
  plaintext: Uint8Array,
  aad: Uint8Array,
  opts?: { chainId?: string; purpose?: string },
): Promise<SealedEnvelope> {
  if (members.length === 0) {
    throw new KageSealError("At least one member KEM public key is required");
  }
  for (const m of members) {
    if (m.bytes.length !== ML_KEM_1024_PUBLIC_KEY_LENGTH) {
      throw new KageSealError(
        `Invalid ML-KEM-1024 public key length: expected ${ML_KEM_1024_PUBLIC_KEY_LENGTH}, got ${m.bytes.length}`,
      );
    }
  }

  try {
    const bytes = qoreSealEncrypt({
      chainId: opts?.chainId ?? DIANA_COSMOS_CHAIN_ID,
      purpose: opts?.purpose ?? QORESEA_PURPOSE_BATCH,
      recipients: members.map((m) => ({ mlkemPublicKey: m.bytes })),
      plaintext,
      aad,
    });
    return {
      version: 1,
      alg: "ML-KEM-1024+AES-256-GCM",
      bytes,
    };
  } catch (err) {
    throw new KageSealError(
      `Failed to seal payload: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

export async function openEnvelope(
  env: SealedEnvelope | Uint8Array,
  memberSecretKey: KemSecretKey | Uint8Array,
  aad: Uint8Array,
  opts?: { chainId?: string; purpose?: string },
): Promise<Uint8Array> {
  const envBytes = env instanceof Uint8Array ? env : env.bytes;
  const skBytes =
    memberSecretKey instanceof Uint8Array
      ? memberSecretKey
      : memberSecretKey.bytes;
  const pkBytes =
    memberSecretKey instanceof Uint8Array
      ? undefined
      : memberSecretKey.publicKey;

  if (skBytes.length !== ML_KEM_1024_SECRET_KEY_LENGTH) {
    throw new KageSealError(
      `Invalid ML-KEM-1024 secret key length: expected ${ML_KEM_1024_SECRET_KEY_LENGTH}, got ${skBytes.length}`,
    );
  }

  try {
    return qoreSealDecrypt({
      chainId: opts?.chainId ?? DIANA_COSMOS_CHAIN_ID,
      purpose: opts?.purpose ?? QORESEA_PURPOSE_BATCH,
      envelope: envBytes,
      mlkemSecretKey: skBytes,
      mlkemPublicKey: pkBytes,
      aad,
    });
  } catch (err) {
    if (isQoreSealError(err)) {
      throw new KageSealError(`Cannot open sealed envelope: ${err.message}`);
    }
    throw new KageSealError(
      `Cannot open sealed envelope: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

export async function sealTask(
  text: string,
  agentKemKey: KemPublicKey,
  aad: Uint8Array = new Uint8Array(0),
): Promise<SealedEnvelope> {
  return sealFor([agentKemKey], textEncoder.encode(text), aad, {
    purpose: QORESEA_PURPOSE_TASK,
  });
}

export async function openTask(
  env: SealedEnvelope | Uint8Array,
  agentKemSecretKey: KemSecretKey | Uint8Array,
  aad: Uint8Array = new Uint8Array(0),
): Promise<string> {
  const plain = await openEnvelope(env, agentKemSecretKey, aad, {
    purpose: QORESEA_PURPOSE_TASK,
  });
  return textDecoder.decode(plain);
}

export function ciphertextHash(env: SealedEnvelope | Uint8Array): Hex {
  const bytes = env instanceof Uint8Array ? env : env.bytes;
  return keccak256(bytes);
}
