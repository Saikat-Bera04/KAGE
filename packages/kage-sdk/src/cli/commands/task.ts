import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { isHex } from "viem";
import { fromHexBytes, toHexBytes } from "../../encoding.js";
import { KageValidationError, NotReadyError } from "../../errors.js";
import { loadKeyFile, type SerializedKeyFile } from "../../node.js";
import { ciphertextHash, fetchKemPublicKey, openTask, sealTask } from "../../seal.js";
import type { Hex, KemPublicKey, KeyBundle } from "../../types.js";
import type { CliConfig } from "../env.js";
import { requireObject, requireString, runJsonCommand } from "../json-io.js";

export interface TaskOpenOutput {
  taskRef: Hex;
  text: string;
}

export interface TaskSealOutput {
  envelope: Hex;
  taskRef: Hex;
}

/** `kage task open`: { envelope } -> { taskRef, text }. taskRef = keccak256(envelope). */
export async function taskOpen(input: unknown, keys: KeyBundle): Promise<TaskOpenOutput> {
  const obj = requireObject(input, "input");
  const envelope = requireString(obj, "envelope");
  if (!isHex(envelope) || envelope.length < 4) {
    throw new KageValidationError('"envelope" must be 0x-prefixed hex', "envelope");
  }
  const bytes = fromHexBytes(envelope);
  const text = await openTask(bytes, keys.kem.secretKey);
  return { taskRef: ciphertextHash(bytes), text };
}

/** `kage task seal`: { text } -> { envelope, taskRef }, sealed with ML-KEM-1024 to one key. */
export async function taskSeal(input: unknown, agentKem: KemPublicKey): Promise<TaskSealOutput> {
  const obj = requireObject(input, "input");
  const text = requireString(obj, "text");
  const env = await sealTask(text, agentKem);
  return { envelope: toHexBytes(env.bytes), taskRef: ciphertextHash(env) };
}

/**
 * Resolves the agent's ML-KEM-1024 public key: from the QoreChain KEM key registry
 * for `--to <address>`, or from a key file's public half with `--to-keys <file>`
 * (local mode, or before the agent's key is registered on chain).
 */
export async function resolveAgentKemKey(opts: {
  to?: string;
  toKeys?: string;
  restUrl: string;
}): Promise<KemPublicKey> {
  if (opts.toKeys) {
    const raw = JSON.parse(await readFile(resolve(opts.toKeys), "utf8")) as Partial<SerializedKeyFile>;
    if (!raw.kem?.publicKey) {
      throw new KageValidationError(`${opts.toKeys} has no kem.publicKey`, "to-keys");
    }
    return { alg: "ML-KEM-1024", bytes: fromHexBytes(raw.kem.publicKey) };
  }
  if (!opts.to) {
    throw new KageValidationError(
      "Pass --to <agentAddress> (registry lookup) or --to-keys <file>",
      "to",
    );
  }
  const key = await fetchKemPublicKey(opts.to, { restUrl: opts.restUrl });
  if (!key) {
    throw new NotReadyError(
      `No ML-KEM-1024 key registered on chain for ${opts.to}`,
      "Register the agent's KEM key with QoreSeal, or pass --to-keys <agent keys.json>.",
    );
  }
  return key;
}

export async function runTask(
  sub: string | undefined,
  config: CliConfig,
  flags: { to?: string; toKeys?: string },
): Promise<number> {
  if (sub === "open") {
    return runJsonCommand(async (input) => taskOpen(input, await loadKeyFile(config.keysFile)));
  }
  if (sub === "seal") {
    return runJsonCommand(async (input) => {
      const key = await resolveAgentKemKey({ ...flags, restUrl: config.restUrl });
      return taskSeal(input, key);
    });
  }
  process.stderr.write("Usage: kage task <open --keys <file> | seal --to <address>>\n");
  return 1;
}

