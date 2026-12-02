import {
  checkV1,
  checkV2,
  checkV3,
  checkV4,
  checkV5,
  checkV6,
  decodeSignedLeaf,
  hashBytes,
  KageValidationError,
  parseBytesField,
  type Hex,
  type SignedLeaf,
  type ViolationCode,
} from "@kage/sdk";
import type { OperatorChain } from "./chain.js";
import type { OperatorConfig } from "./config.js";
import type { OperatorStore } from "./store.js";

export type IntakeResult =
  | {
      ok: true;
      queued: true;
      idempotent?: boolean;
      position: number;
      expectedBatchNo: string;
      leaf: SignedLeaf;
    }
  | {
      ok: false;
      status: number;
      code: string;
      violation?: ViolationCode;
      message: string;
      hint?: string;
    };

export async function processIntake(
  body: unknown,
  chain: OperatorChain,
  store: OperatorStore,
  config: OperatorConfig,
): Promise<IntakeResult> {
  if (!body || typeof body !== "object") {
    return {
      ok: false,
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Request body must be a JSON object",
      hint: "Send { leaf: SignedLeafJSON, agentKey: hex }.",
    };
  }

  const raw = body as { leaf?: unknown; agentKey?: unknown };
  let leaf: SignedLeaf;
  try {
    leaf = decodeSignedLeaf(raw.leaf);
  } catch (err) {
    return {
      ok: false,
      status: 422,
      code: "VALIDATION_ERROR",
      message: err instanceof Error ? err.message : "Invalid SignedLeafJSON",
      hint: err instanceof KageValidationError ? err.hint : undefined,
    };
  }

  if (typeof raw.agentKey !== "string" || !raw.agentKey.startsWith("0x")) {
    return {
      ok: false,
      status: 422,
      code: "VALIDATION_ERROR",
      message: "agentKey must be a hex-encoded ML-DSA-87 public key",
    };
  }
  const agentKeyHex = raw.agentKey as Hex;

  // Idempotent if already queued or batched
  const leafHashKey = leaf.hash.toLowerCase();
  if (store.state.seenLeafHashes[leafHashKey]) {
    const qIdx = store.state.queue.findIndex(
      (q) => q.leaf.hash.toLowerCase() === leafHashKey,
    );
    return {
      ok: true,
      queued: true,
      idempotent: true,
      position: qIdx >= 0 ? qIdx + 1 : 0,
      expectedBatchNo: (store.state.head.batchNo + 1n).toString(10),
      leaf,
    };
  }

  const cached = await chain.getMandateCached(leaf.mandateId);
  if (!cached || !cached.onChain.active) {
    return {
      ok: false,
      status: 422,
      code: "V1",
      violation: "V1",
      message: `Mandate ${leaf.mandateId} is not registered or inactive`,
    };
  }

  const reject = async (
    violation: ViolationCode,
    message: string,
    hint?: string,
  ): Promise<IntakeResult> => {
    store.state.rejectedAtIntake.push({
      leaf,
      agentKey: agentKeyHex,
      reason: `${violation}: ${message}`,
      at: Date.now(),
    });
    await store.save();
    return {
      ok: false,
      status: 422,
      code: violation,
      violation,
      message,
      hint,
    };
  };

  // V1: agentKey matches mandate + signature verifies
  const providedKeyBytes = parseBytesField(agentKeyHex);
  if (
    hashBytes(providedKeyBytes).toLowerCase() !==
    hashBytes(cached.sdk.agentKey.bytes).toLowerCase()
  ) {
    return reject("V1", "agentKey does not match mandate.agentKeyHash");
  }
  if (
    !checkV1(leaf, cached.sdk, {
      chainId: config.chainId,
      settlementAddress: config.settlementAddress,
    })
  ) {
    return reject("V1", "Invalid agent ML-DSA-87 signature");
  }

  // V2: recipient allowed
  if (!checkV2(leaf, cached.sdk)) {
    return reject(
      "V2",
      `Recipient ${leaf.recipient} is not permitted by mandate`,
    );
  }

  // V3: perTxCap
  if (!checkV3(leaf, cached.sdk)) {
    return reject(
      "V3",
      `Amount ${leaf.amount} exceeds perTxCap ${cached.sdk.perTxCap}`,
    );
  }

  // V4: totalCap
  if (!checkV4(leaf, cached.sdk)) {
    return reject(
      "V4",
      `spentAfter ${leaf.spentAfter} exceeds totalCap ${cached.sdk.totalCap}`,
    );
  }

  // V5: chain tip check
  const mandateKey = leaf.mandateId.toLowerCase();
  const tip = store.state.tips[mandateKey] ?? null;
  if (!checkV5(tip, leaf)) {
    return reject(
      "V5",
      `Broken leaf chain: expected seq ${tip ? tip.seq + 1n : 1n}, got ${leaf.seq}`,
    );
  }

  // V6: validFrom / expiresAt / revokedAt at expected submit time
  const expectedSubmittedAt = BigInt(
    Math.floor((Date.now() + config.batchIntervalMs) / 1000),
  );
  if (
    !checkV6(
      leaf,
      cached.sdk,
      expectedSubmittedAt,
      cached.onChain.revokedAt > 0n ? cached.onChain.revokedAt : undefined,
    )
  ) {
    return reject("V6", "Mandate expired, not yet valid, or revoked");
  }

  // Queue + optimistic tip advance
  store.state.queue.push({
    leaf,
    agentKey: agentKeyHex,
    queuedAt: Date.now(),
  });
  store.state.tips[mandateKey] = leaf;
  store.state.seenLeafHashes[leafHashKey] = true;
  await store.save();

  return {
    ok: true,
    queued: true,
    position: store.state.queue.length,
    expectedBatchNo: (store.state.head.batchNo + 1n).toString(10),
    leaf,
  };
}
