import { ZERO_BYTES32 } from "./constants.js";
import type { SigningDomain } from "./encoding.js";
import { verifyLeafSig } from "./leaf.js";
import { buildTree } from "./merkle.js";
import type {
  ChallengeArgs,
  Hex,
  Mandate,
  SignedBatch,
  SignedLeaf,
  SignedMandate,
  Violation,
} from "./types.js";

export function checkV1(
  leaf: SignedLeaf,
  mandate: Mandate | SignedMandate,
  domain?: SigningDomain,
): boolean {
  return verifyLeafSig(leaf, mandate.agentKey, domain);
}

export function checkV2(
  leaf: SignedLeaf,
  mandate: Mandate | SignedMandate,
): boolean {
  const target = leaf.recipient.toLowerCase();
  return mandate.recipients.some((r) => r.toLowerCase() === target);
}

export function checkV3(
  leaf: SignedLeaf,
  mandate: Mandate | SignedMandate,
): boolean {
  return leaf.amount > 0n && leaf.amount <= mandate.perTxCap;
}

export function checkV4(
  leaf: SignedLeaf,
  mandate: Mandate | SignedMandate,
): boolean {
  return leaf.spentAfter <= mandate.totalCap;
}

export function checkV5(prev: SignedLeaf | null, leaf: SignedLeaf): boolean {
  if (prev === null) {
    return (
      leaf.seq === 1n &&
      leaf.spentAfter === leaf.amount &&
      leaf.prevLeafHash.toLowerCase() === ZERO_BYTES32.toLowerCase()
    );
  }

  return (
    leaf.seq === prev.seq + 1n &&
    leaf.spentAfter === prev.spentAfter + leaf.amount &&
    leaf.prevLeafHash.toLowerCase() === prev.hash.toLowerCase()
  );
}

export function checkV6(
  _leaf: SignedLeaf,
  mandate: Mandate | SignedMandate,
  submittedAt: bigint,
  revokedAt?: bigint,
): boolean {
  if (submittedAt < mandate.validFrom || submittedAt > mandate.expiresAt) {
    return false;
  }
  if (revokedAt !== undefined && revokedAt > 0n && submittedAt >= revokedAt) {
    return false;
  }
  return true;
}

export interface MandateHistory {
  lastLeafByMandate?: Map<Hex, SignedLeaf> | Record<string, SignedLeaf>;
  revokedAtByMandate?: Map<Hex, bigint> | Record<string, bigint>;
  domain?: SigningDomain;
}

function lookupMandate(
  mandates: Map<Hex, Mandate | SignedMandate> | Record<string, Mandate | SignedMandate>,
  mandateId: Hex,
): (Mandate | SignedMandate) | undefined {
  if (mandates instanceof Map) {
    return mandates.get(mandateId) ?? mandates.get(mandateId.toLowerCase() as Hex);
  }
  return mandates[mandateId] ?? mandates[mandateId.toLowerCase()];
}

function lookupHistoryLeaf(
  map: Map<Hex, SignedLeaf> | Record<string, SignedLeaf> | undefined,
  mandateId: Hex,
): SignedLeaf | null {
  if (!map) return null;
  if (map instanceof Map) {
    return map.get(mandateId) ?? map.get(mandateId.toLowerCase() as Hex) ?? null;
  }
  return map[mandateId] ?? map[mandateId.toLowerCase()] ?? null;
}

function lookupRevokedAt(
  map: Map<Hex, bigint> | Record<string, bigint> | undefined,
  mandateId: Hex,
): bigint | undefined {
  if (!map) return undefined;
  if (map instanceof Map) {
    return map.get(mandateId) ?? map.get(mandateId.toLowerCase() as Hex);
  }
  return map[mandateId] ?? map[mandateId.toLowerCase()];
}

export function checkBatch(
  batch: SignedBatch,
  mandates:
    | Map<Hex, Mandate | SignedMandate>
    | Record<string, Mandate | SignedMandate>,
  history: MandateHistory = {},
): Violation[] {
  const violations: Violation[] = [];
  const lastByMandate = new Map<string, { leaf: SignedLeaf; index: number }>();

  for (let i = 0; i < batch.leaves.length; i++) {
    const leaf = batch.leaves[i]!;
    const mandateKey = leaf.mandateId.toLowerCase() as Hex;
    const mandate = lookupMandate(mandates, leaf.mandateId);

    if (!mandate) {
      violations.push({
        code: "V1",
        leafIndex: i,
        reason: `Unknown mandate ${leaf.mandateId}`,
      });
      continue;
    }

    if (!checkV1(leaf, mandate, history.domain)) {
      violations.push({
        code: "V1",
        leafIndex: i,
        reason: "Invalid agent ML-DSA-87 signature",
      });
    }

    if (!checkV2(leaf, mandate)) {
      violations.push({
        code: "V2",
        leafIndex: i,
        reason: `Recipient ${leaf.recipient} is not in mandate recipients`,
      });
    }

    if (!checkV3(leaf, mandate)) {
      violations.push({
        code: "V3",
        leafIndex: i,
        reason: `Amount ${leaf.amount} exceeds perTxCap ${mandate.perTxCap}`,
      });
    }

    if (!checkV4(leaf, mandate)) {
      violations.push({
        code: "V4",
        leafIndex: i,
        reason: `spentAfter ${leaf.spentAfter} exceeds totalCap ${mandate.totalCap}`,
      });
    }

    const inBatchPrev = lastByMandate.get(mandateKey);
    const prevLeaf =
      inBatchPrev?.leaf ?? lookupHistoryLeaf(history.lastLeafByMandate, leaf.mandateId);

    if (!checkV5(prevLeaf, leaf)) {
      violations.push({
        code: "V5",
        leafIndex: i,
        secondLeafIndex: inBatchPrev?.index,
        reason: "Broken leaf sequence, spentAfter, or prevLeafHash chain",
      });
    }

    const revokedAt = lookupRevokedAt(history.revokedAtByMandate, leaf.mandateId);
    if (!checkV6(leaf, mandate, batch.header.submittedAt, revokedAt)) {
      violations.push({
        code: "V6",
        leafIndex: i,
        reason: "Mandate expired, not yet valid, or revoked",
      });
    }

    lastByMandate.set(mandateKey, { leaf, index: i });
  }

  return violations;
}

export function buildChallenge(
  violation: Violation,
  batch: SignedBatch,
): ChallengeArgs {
  const tree = buildTree(batch.leaves.map((l) => l.hash));
  const leaf = batch.leaves[violation.leafIndex];
  if (!leaf) {
    throw new Error(`Leaf index ${violation.leafIndex} not found in batch`);
  }

  const args: ChallengeArgs = {
    batchNo: batch.header.batchNo,
    violationCode: violation.code,
    leafIndex: violation.leafIndex,
    leaf,
    proof: tree.proof(violation.leafIndex),
  };

  if (violation.secondLeafIndex !== undefined) {
    const secondLeaf = batch.leaves[violation.secondLeafIndex];
    if (secondLeaf) {
      args.secondLeafIndex = violation.secondLeafIndex;
      args.secondLeaf = secondLeaf;
      args.secondProof = tree.proof(violation.secondLeafIndex);
    }
  }

  return args;
}
