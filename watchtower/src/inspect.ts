import {
  buildChallenge,
  buildTree,
  checkBatch,
  type ChallengeArgs,
  type Hex,
  type KageClient,
  type Mandate,
  type SignedBatch,
  type SignedLeaf,
  type Violation,
  type ViolationCode,
} from "@kage/sdk";
import type { Logger } from "./log.js";
import {
  onChainMandateToSdkMandate,
  type WatchedBatch,
  type WatchtowerStore,
} from "./store.js";

const VIOLATION_PRIORITY: Record<ViolationCode, number> = {
  V2: 0,
  V3: 1,
  V4: 2,
  V6: 3,
  V5: 4,
  V1: 5,
};

export function sortViolationsByPriority(violations: Violation[]): Violation[] {
  return [...violations].sort(
    (a, b) => VIOLATION_PRIORITY[a.code] - VIOLATION_PRIORITY[b.code],
  );
}

export function pickPriorityViolation(
  violations: Violation[],
): Violation | null {
  if (violations.length === 0) return null;
  return sortViolationsByPriority(violations)[0] ?? null;
}

export type InspectOutcome =
  | { kind: "clean" }
  | { kind: "invalid-payload"; detail: string }
  | {
      kind: "violations";
      signedBatch: SignedBatch;
      violations: Violation[];
      challenges: ChallengeArgs[];
    };

export async function inspectWatchedBatch(
  batch: WatchedBatch,
  client: KageClient,
  store: WatchtowerStore,
  _log: Logger,
): Promise<InspectOutcome> {
  // 1. Rebuild Merkle tree and verify against header.actionRoot
  if (batch.leaves.length === 0) {
    return { kind: "invalid-payload", detail: "Batch contains 0 leaves" };
  }
  const tree = buildTree(batch.leaves.map((l) => l.hash));
  if (tree.root.toLowerCase() !== batch.header.actionRoot.toLowerCase()) {
    return {
      kind: "invalid-payload",
      detail: `Action root mismatch: expected ${batch.header.actionRoot}, computed ${tree.root}`,
    };
  }

  // 2. Load mandates (cached until MandateRevoked)
  const mandatesMap = new Map<Hex, Mandate>();
  const lastLeafByMandate = new Map<Hex, SignedLeaf>();
  const revokedAtByMandate = new Map<Hex, bigint>();

  for (const leaf of batch.leaves) {
    const mKey = leaf.mandateId.toLowerCase() as Hex;
    if (!mandatesMap.has(leaf.mandateId)) {
      let cached = store.state.mandates[mKey];
      if (!cached) {
        const fetched = await client.getMandate(leaf.mandateId);
        if (fetched && fetched.userKey !== "0x") {
          store.state.mandates[mKey] = fetched;
          cached = fetched;
        }
      }
      if (cached) {
        mandatesMap.set(leaf.mandateId, onChainMandateToSdkMandate(cached));
        if (cached.revokedAt > 0n) {
          revokedAtByMandate.set(leaf.mandateId, cached.revokedAt);
        }
      }
    }

    const revokedAt = store.state.revokedAtByMandate[mKey];
    if (revokedAt !== undefined && revokedAt > 0n) {
      revokedAtByMandate.set(leaf.mandateId, revokedAt);
    }

    const history = store.state.leafHistoryByMandate[mKey];
    if (history && history.length > 0) {
      lastLeafByMandate.set(leaf.mandateId, history[history.length - 1]!);
    }
  }

  const signedBatch: SignedBatch = {
    header: batch.header,
    headerHash: batch.headerHash,
    operatorSig: { alg: "ML-DSA-87", bytes: new Uint8Array(4627) },
    leaves: batch.leaves,
  };

  // 3. Run SDK checkBatch
  const violations = checkBatch(signedBatch, mandatesMap, {
    lastLeafByMandate,
    revokedAtByMandate,
    domain: {
      chainId: client.chainId,
      settlementAddress: client.settlementAddress,
    },
  });

  if (violations.length === 0) {
    for (const leaf of batch.leaves) {
      const mKey = leaf.mandateId.toLowerCase();
      const list = store.state.leafHistoryByMandate[mKey] ?? [];
      list.push(leaf);
      store.state.leafHistoryByMandate[mKey] = list;
    }
    batch.inspected = true;
    await store.save();
    return { kind: "clean" };
  }

  const sorted = sortViolationsByPriority(violations);
  const challenges = sorted.map((v) =>
    attachCrossBatchSecond(buildChallenge(v, signedBatch), batch, store),
  );
  batch.inspected = true;
  await store.save();

  return {
    kind: "violations",
    signedBatch,
    violations: sorted,
    challenges,
  };
}

/**
 * A V5 break against a leaf from an earlier batch (fork: same seq, different hash;
 * or a broken link to the previous leaf) can only be proven on chain with that
 * second leaf and its Merkle proof. buildChallenge only sees the current batch, so
 * look the partner leaf up in batches this watchtower has already decrypted.
 */
export function attachCrossBatchSecond(
  args: ChallengeArgs,
  batch: WatchedBatch,
  store: WatchtowerStore,
): ChallengeArgs {
  if (args.violationCode !== "V5" || args.secondLeaf || args.leaf.seq <= 1n) {
    return args;
  }
  const leaf = args.leaf;
  const others = Object.values(store.state.batches)
    .filter(
      (b) =>
        b !== batch &&
        b.batchNo < batch.batchNo &&
        (b.status === "pending" || b.status === "final") &&
        b.leaves.length > 0,
    )
    .sort((a, b) => (a.batchNo > b.batchNo ? -1 : 1));
  for (const other of others) {
    const idx = other.leaves.findIndex(
      (l) =>
        l.mandateId.toLowerCase() === leaf.mandateId.toLowerCase() &&
        ((l.seq === leaf.seq && l.hash.toLowerCase() !== leaf.hash.toLowerCase()) ||
          l.hash.toLowerCase() === leaf.prevLeafHash.toLowerCase()),
    );
    if (idx < 0) continue;
    const tree = buildTree(other.leaves.map((l) => l.hash));
    return {
      ...args,
      secondLeaf: other.leaves[idx],
      secondLeafIndex: idx,
      secondProof: tree.proof(idx),
      secondBatchNo: other.batchNo,
    };
  }
  return args;
}
