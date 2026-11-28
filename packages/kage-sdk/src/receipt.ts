import type { OnChainBatch, OnChainMandate } from "./chain.js";
import { RECEIPT_CHECK_LABELS } from "./constants.js";
import { fromHexBytes } from "./encoding.js";
import { verifyMandate } from "./mandate.js";
import { buildTree, verifyProof } from "./merkle.js";
import { verifyBatchSig } from "./batch.js";
import type {
  Hex,
  PqPublicKey,
  Receipt,
  ReceiptCheck,
  SignedBatch,
  SignedMandate,
} from "./types.js";

export interface ReceiptChainReader {
  getMandate(mandateId: Hex): Promise<OnChainMandate>;
  getBatch(batchNo: bigint): Promise<OnChainBatch>;
  isLeafPaid(leafHash: Hex): Promise<boolean>;
}

export interface VerifyReceiptOptions {
  onCheck?: (check: ReceiptCheck) => void;
  mandate?: SignedMandate;
  batch?: SignedBatch;
  operatorKey?: PqPublicKey;
  expectedCiphertextHash?: Hex;
  nowSeconds?: bigint;
}

export function buildReceipt(
  taskRef: Hex,
  batch: SignedBatch,
  txs: Receipt["txHashes"] & { mandateId?: Hex },
): Receipt {
  const mandateId = txs.mandateId ?? batch.leaves[0]?.mandateId ?? "0x";
  return {
    version: 1,
    taskRef,
    mandateId: mandateId as Hex,
    batchNo: batch.header.batchNo,
    leafHashes: batch.leaves.map((l) => l.hash),
    txHashes: {
      mandate: txs.mandate,
      batch: txs.batch,
      finalize: txs.finalize,
      withdrawals: [...txs.withdrawals],
    },
    checks: RECEIPT_CHECK_LABELS.map((label, idx) => ({
      id: (idx + 1) as ReceiptCheck["id"],
      label,
      ok: null,
    })),
  };
}

export async function verifyReceipt(
  receipt: Receipt,
  client: ReceiptChainReader,
  opts: VerifyReceiptOptions = {},
): Promise<Receipt> {
  const checks: ReceiptCheck[] = RECEIPT_CHECK_LABELS.map((label, idx) => ({
    id: (idx + 1) as ReceiptCheck["id"],
    label,
    ok: null,
  }));

  const emit = (check: ReceiptCheck) => {
    checks[check.id - 1] = check;
    opts.onCheck?.(check);
  };

  let onChainMandate: OnChainMandate | null = null;
  let onChainBatch: OnChainBatch | null = null;

  // 1. Mandate signature verified
  try {
    onChainMandate = await client.getMandate(receipt.mandateId);
    let ok = Boolean(onChainMandate && onChainMandate.userKey !== "0x");
    let detail = ok ? "Mandate registered on chain" : "Mandate not found on chain";

    if (ok && opts.mandate) {
      ok = await verifyMandate(opts.mandate);
      detail = ok
        ? "ML-DSA-87 mandate signature verified"
        : "Mandate ML-DSA-87 signature invalid";
    } else if (ok && onChainMandate) {
      const keyBytes = fromHexBytes(onChainMandate.userKey);
      if (keyBytes.length === 0) {
        ok = false;
        detail = "Mandate userKey is empty";
      }
    }

    emit({
      id: 1,
      label: RECEIPT_CHECK_LABELS[0],
      ok,
      detail,
      txHash: receipt.txHashes.mandate,
    });
  } catch (err) {
    emit({
      id: 1,
      label: RECEIPT_CHECK_LABELS[0],
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
      txHash: receipt.txHashes.mandate,
    });
  }

  // 2. Batch signature verified
  try {
    onChainBatch = await client.getBatch(receipt.batchNo);
    let ok = Boolean(
      onChainBatch && onChainBatch.batchNo === receipt.batchNo,
    );
    let detail = ok ? "Batch header recorded on chain" : "Batch not found on chain";

    if (ok && opts.batch && opts.operatorKey) {
      ok = verifyBatchSig(opts.batch, opts.operatorKey);
      detail = ok
        ? "Operator ML-DSA-87 batch signature verified"
        : "Operator ML-DSA-87 batch signature invalid";
    }

    emit({
      id: 2,
      label: RECEIPT_CHECK_LABELS[1],
      ok,
      detail,
      txHash: receipt.txHashes.batch,
    });
  } catch (err) {
    emit({
      id: 2,
      label: RECEIPT_CHECK_LABELS[1],
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
      txHash: receipt.txHashes.batch,
    });
  }

  // 3. Actions included in batch
  try {
    let ok = false;
    let detail = "Batch not loaded";
    if (onChainBatch) {
      if (receipt.leafHashes.length === 0) {
        ok = false;
        detail = "Receipt has no leaf hashes";
      } else {
        const tree = buildTree(receipt.leafHashes);
        const rootMatches =
          tree.root.toLowerCase() === onChainBatch.actionRoot.toLowerCase();
        const proofOk = receipt.leafHashes.every((lh, idx) =>
          verifyProof(lh, tree.proof(idx), onChainBatch!.actionRoot),
        );
        ok = rootMatches && proofOk;
        detail = ok
          ? `${receipt.leafHashes.length} action(s) verified against actionRoot`
          : "Merkle root mismatch against on-chain actionRoot";
      }
    }
    emit({
      id: 3,
      label: RECEIPT_CHECK_LABELS[2],
      ok,
      detail,
    });
  } catch (err) {
    emit({
      id: 3,
      label: RECEIPT_CHECK_LABELS[2],
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 4. Ciphertext hash matches
  try {
    let ok = false;
    let detail = "Batch not loaded";
    if (onChainBatch) {
      const expected =
        opts.expectedCiphertextHash ?? opts.batch?.header.ciphertextHash;
      if (expected) {
        ok =
          expected.toLowerCase() ===
          onChainBatch.ciphertextHash.toLowerCase();
        detail = ok
          ? "Sealed payload ciphertextHash matches on-chain header"
          : "Ciphertext hash mismatch";
      } else {
        ok =
          onChainBatch.ciphertextHash !==
          "0x0000000000000000000000000000000000000000000000000000000000000000";
        detail = ok
          ? "On-chain ciphertextHash recorded"
          : "On-chain ciphertextHash is zero";
      }
    }
    emit({
      id: 4,
      label: RECEIPT_CHECK_LABELS[3],
      ok,
      detail,
    });
  } catch (err) {
    emit({
      id: 4,
      label: RECEIPT_CHECK_LABELS[3],
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 5. Challenge window closed clean
  try {
    let ok = false;
    let detail = "Batch not loaded";
    if (onChainBatch) {
      const now =
        opts.nowSeconds ?? BigInt(Math.floor(Date.now() / 1000));
      if (onChainBatch.challenged) {
        ok = false;
        detail = "Batch was challenged";
      } else if (now < onChainBatch.challengeDeadline && !onChainBatch.finalized) {
        ok = false;
        detail = `Challenge window open until ${onChainBatch.challengeDeadline}`;
      } else {
        ok = true;
        detail = "Challenge window closed with no violations";
      }
    }
    emit({
      id: 5,
      label: RECEIPT_CHECK_LABELS[4],
      ok,
      detail,
    });
  } catch (err) {
    emit({
      id: 5,
      label: RECEIPT_CHECK_LABELS[4],
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  // 6. Batch final
  try {
    let ok = false;
    let detail = "Batch not loaded";
    if (onChainBatch) {
      ok = onChainBatch.finalized && !onChainBatch.challenged;
      detail = ok ? "Batch finalized on chain" : "Batch is not finalized";
    }
    emit({
      id: 6,
      label: RECEIPT_CHECK_LABELS[5],
      ok,
      detail,
      txHash: receipt.txHashes.finalize,
    });
  } catch (err) {
    emit({
      id: 6,
      label: RECEIPT_CHECK_LABELS[5],
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
      txHash: receipt.txHashes.finalize,
    });
  }

  // 7. Withdrawals paid
  try {
    if (receipt.leafHashes.length === 0) {
      emit({
        id: 7,
        label: RECEIPT_CHECK_LABELS[6],
        ok: false,
        detail: "No leaves to verify",
      });
    } else {
      const statuses = await Promise.all(
        receipt.leafHashes.map((lh) => client.isLeafPaid(lh)),
      );
      const paidCount = statuses.filter(Boolean).length;
      const ok = paidCount === receipt.leafHashes.length;
      emit({
        id: 7,
        label: RECEIPT_CHECK_LABELS[6],
        ok,
        detail: ok
          ? `All ${paidCount}/${receipt.leafHashes.length} leaf withdrawals paid`
          : `${paidCount}/${receipt.leafHashes.length} leaf withdrawals paid`,
        txHash: receipt.txHashes.withdrawals[0],
      });
    }
  } catch (err) {
    emit({
      id: 7,
      label: RECEIPT_CHECK_LABELS[6],
      ok: false,
      detail: err instanceof Error ? err.message : String(err),
      txHash: receipt.txHashes.withdrawals[0],
    });
  }

  return {
    ...receipt,
    checks,
  };
}
