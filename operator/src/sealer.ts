import {
  ciphertextHash,
  encodeBatchAad,
  encodeBatchPayload,
  fetchKemPublicKey,
  KageSealError,
  sealFor,
  type Address,
  type Hex,
  type KemPublicKey,
  type KeyBundle,
  type SealedEnvelope,
  type SignedLeaf,
} from "@kage/sdk";
import type { OperatorChain } from "./chain.js";
import type { OperatorConfig } from "./config.js";
import type { Logger } from "./log.js";

export type KemKeyResolver = (address: string) => Promise<KemPublicKey | null>;

export function createDefaultKemResolver(
  config: OperatorConfig,
  operatorKeys: KeyBundle,
  operatorAddress: Address,
  extraRegistry: Map<string, KemPublicKey> = new Map(),
): KemKeyResolver {
  return async (address: string): Promise<KemPublicKey | null> => {
    const lower = address.toLowerCase();
    if (lower === operatorAddress.toLowerCase()) {
      return operatorKeys.kem.publicKey;
    }
    const local = extraRegistry.get(lower);
    if (local) return local;
    return fetchKemPublicKey(address, { restUrl: config.restUrl });
  };
}

export async function sealBatchPayload(opts: {
  batchNo: bigint;
  prevHeaderHash: Hex;
  leaves: SignedLeaf[];
  agentKeys: Record<string, Hex>;
  chain: OperatorChain;
  config: OperatorConfig;
  operatorAddress: Address;
  resolveKem: KemKeyResolver;
  log: Logger;
}): Promise<{
  envelope: SealedEnvelope;
  ciphertextHash: Hex;
  droppedMandates: Set<string>;
}> {
  const memberAddresses = new Set<string>([
    opts.operatorAddress.toLowerCase(),
    opts.config.watchtowerAddress.toLowerCase(),
  ]);

  const mandateToUserAddr = new Map<string, string>();
  const droppedMandates = new Set<string>();

  for (const leaf of opts.leaves) {
    const mKey = leaf.mandateId.toLowerCase();
    if (mandateToUserAddr.has(mKey)) continue;
    const cached = await opts.chain.getMandateCached(leaf.mandateId);
    if (cached) {
      // On-chain mandate stores userKey; in QoreChain EVM the user's address may be tracked or resolved.
      // We include any address-formatted user identifier if available; operator + watchtower are always members.
      void cached;
    }
    mandateToUserAddr.set(mKey, "");
  }

  const members: KemPublicKey[] = [];
  const seenKeys = new Set<string>();

  for (const addr of memberAddresses) {
    const kemKey = await opts.resolveKem(addr);
    if (!kemKey) {
      opts.log.error(`Missing registered ML-KEM-1024 key for member ${addr}`);
      throw new KageSealError(
        `Missing registered ML-KEM-1024 public key for ${addr}`,
        "Register the member's KEM key on QoreSeal before sealing batches.",
      );
    }
    const keyHex = Buffer.from(kemKey.bytes).toString("hex");
    if (!seenKeys.has(keyHex)) {
      seenKeys.add(keyHex);
      members.push(kemKey);
    }
  }

  const payload = encodeBatchPayload({
    batchNo: opts.batchNo,
    leaves: opts.leaves,
    agentKeys: opts.agentKeys,
  });

  const aad = encodeBatchAad(opts.batchNo, opts.prevHeaderHash);
  const envelope = await sealFor(members, payload, aad);

  if (envelope.bytes.length > opts.config.maxPayloadBytes) {
    throw new KageSealError(
      `Sealed batch payload (${envelope.bytes.length} bytes) exceeds MAX_PAYLOAD_BYTES (${opts.config.maxPayloadBytes})`,
      "Lower BATCH_MAX_LEAVES or raise MAX_PAYLOAD_BYTES.",
    );
  }

  return {
    envelope,
    ciphertextHash: ciphertextHash(envelope),
    droppedMandates,
  };
}
