import { getAddress, isAddress, isHex } from "viem";
import { ZERO_BYTES32 } from "../../constants.js";
import { encodeSignedLeafJson, signingDigest, toHexBytes, type SigningDomain } from "../../encoding.js";
import { KageValidationError } from "../../errors.js";
import { hashLeaf, nextLeaf, signLeaf } from "../../leaf.js";
import { loadKeyFile } from "../../node.js";
import type { Address, Hex, KeyBundle, SignedLeaf, SignedLeafJSON } from "../../types.js";
import type { CliConfig } from "../env.js";
import { requireObject, requireString, runJsonCommand } from "../json-io.js";

export interface LeafSignOutput {
  leaf: SignedLeafJSON;
  agentKey: Hex;
  /** EIP-712-style struct hash of the unsigned leaf (spec/action-leaf.md). */
  structHash: Hex;
  /** digest(chainId, settlement, structHash): what the agent signed. */
  digest: Hex;
}

function hex32(obj: Record<string, unknown>, field: string): Hex {
  const v = requireString(obj, field);
  if (!isHex(v) || v.length !== 66) {
    throw new KageValidationError(`"${field}" must be a 32-byte 0x hex string`, field);
  }
  return v.toLowerCase() as Hex;
}

function uint(obj: Record<string, unknown>, field: string): bigint {
  const v = obj[field];
  if (typeof v !== "string" || !/^\d+$/.test(v)) {
    throw new KageValidationError(
      `"${field}" must be a non-negative integer string (token base units)`,
      field,
    );
  }
  return BigInt(v);
}

/**
 * `kage leaf sign`: builds the next action leaf from the operator's `next` tip and
 * signs it with the agent's ML-DSA-87 key under the settlement's signing domain.
 *
 * stdin:  { mandateId, recipient, amount, taskRef, next: { seq, prevLeafHash, spentAfter } }
 *         amount and spentAfter are decimal strings in token base units; next.spentAfter
 *         is the running total *before* this leaf (as GET /v1/mandates/:id/next returns it).
 * stdout: { leaf: SignedLeafJSON, agentKey, structHash, digest }
 */
export async function leafSign(
  input: unknown,
  keys: KeyBundle,
  domain: SigningDomain,
): Promise<LeafSignOutput> {
  const obj = requireObject(input, "input");
  const mandateId = hex32(obj, "mandateId");
  const taskRef = hex32(obj, "taskRef");
  const recipientRaw = requireString(obj, "recipient");
  if (!isAddress(recipientRaw, { strict: false })) {
    throw new KageValidationError(`Invalid recipient address: ${recipientRaw}`, "recipient");
  }
  const recipient = getAddress(recipientRaw) as Address;
  const amount = uint(obj, "amount");

  const next = requireObject(obj.next, "next");
  const seq = uint(next, "seq");
  const prevLeafHash = hex32(next, "prevLeafHash");
  const spentBefore = uint(next, "spentAfter");

  if (seq < 1n) throw new KageValidationError('"next.seq" must be >= 1', "next.seq");
  let prev: SignedLeaf | null = null;
  if (seq === 1n) {
    if (prevLeafHash !== ZERO_BYTES32 || spentBefore !== 0n) {
      throw new KageValidationError(
        "seq 1 requires prevLeafHash = 0x00…00 and spentAfter = 0",
        "next",
      );
    }
  } else {
    // nextLeaf() only reads seq, spentAfter and hash from the previous leaf.
    prev = { seq: seq - 1n, spentAfter: spentBefore, hash: prevLeafHash } as SignedLeaf;
  }

  const leaf = nextLeaf(prev, { id: mandateId } as Parameters<typeof nextLeaf>[1], {
    recipient,
    amount,
    taskRef,
  });
  const signed = await signLeaf(leaf, keys.dsa.secretKey, domain);
  const structHash = hashLeaf(leaf);
  return {
    leaf: encodeSignedLeafJson(signed),
    agentKey: toHexBytes(keys.dsa.publicKey.bytes),
    structHash,
    digest: signingDigest(structHash, domain),
  };
}

export function cliSigningDomain(config: CliConfig): SigningDomain {
  if (!config.settlementAddress) {
    throw new KageValidationError(
      "KAGE_SETTLEMENT_ADDRESS (or --address) is required: signatures are bound to the settlement contract",
      "KAGE_SETTLEMENT_ADDRESS",
      "Set it from contracts/deployments/<network>.json.",
    );
  }
  return { chainId: config.chainId, settlementAddress: config.settlementAddress };
}

export async function runLeaf(sub: string | undefined, config: CliConfig): Promise<number> {
  if (sub === "sign") {
    return runJsonCommand(async (input) =>
      leafSign(input, await loadKeyFile(config.keysFile), cliSigningDomain(config)),
    );
  }
  process.stderr.write("Usage: kage leaf sign --keys <file>\n");
  return 1;
}
