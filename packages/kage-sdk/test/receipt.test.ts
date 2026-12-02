import { keccak256, toBytes } from "viem";
import { describe, expect, it } from "vitest";
import {
  buildBatch,
  buildMandate,
  buildReceipt,
  generateKeys,
  nextLeaf,
  signBatch,
  signLeaf,
  signMandate,
  verifyReceipt,
  ZERO_BYTES32,
  type Address,
  type OnChainBatch,
  type OnChainMandate,
  type ReceiptChainReader,
} from "../src/index.js";

const ASSET: Address = "0x1111111111111111111111111111111111111111";
const RECIP: Address = "0x2222222222222222222222222222222222222222";
const OPERATOR: Address = "0x4444444444444444444444444444444444444444";

describe("receipt 7-check verification", () => {
  it("passes all 7 checks and fails each individual check cleanly", async () => {
    const userKeys = await generateKeys();
    const agentKeys = await generateKeys();
    const opKeys = await generateKeys();

    const m = buildMandate({
      userKey: userKeys.dsa.publicKey,
      agentKey: agentKeys.dsa.publicKey,
      asset: ASSET,
      recipients: [RECIP],
      perTxCap: 100n,
      totalCap: 500n,
      validFrom: 1000n,
      expiresAt: 2000n,
    });
    const signedMandate = await signMandate(m, userKeys.dsa.secretKey);
    const taskRef = keccak256(toBytes("task-1"));
    const leaf = await signLeaf(
      nextLeaf(null, signedMandate, {
        recipient: RECIP,
        amount: 50n,
        taskRef,
      }),
      agentKeys.dsa.secretKey,
    );
    const ctHash = keccak256(toBytes("sealed-payload"));
    const header = buildBatch({
      batchNo: 1n,
      leaves: [leaf],
      ciphertextHash: ctHash,
      submittedAt: 1200n,
    });
    const signedBatch = await signBatch(header, [leaf], opKeys.dsa.secretKey);

    const receipt = buildReceipt(taskRef, signedBatch, {
      mandateId: signedMandate.id,
      mandate: keccak256(toBytes("tx-m")),
      batch: keccak256(toBytes("tx-b")),
      finalize: keccak256(toBytes("tx-f")),
      withdrawals: [keccak256(toBytes("tx-w"))],
    });

    const baseMandate: OnChainMandate = {
      userKey: "0x01",
      agentKey: "0x01",
      asset: ASSET,
      recipients: [RECIP],
      perTxCap: 100n,
      totalCap: 500n,
      validFrom: 1000n,
      expiresAt: 2000n,
      revokedAt: 0n,
      active: true,
      user: OPERATOR,
      userKeyHash: ZERO_BYTES32,
      agentKeyHash: ZERO_BYTES32,
      deposited: 500n,
      paid: 0n,
      reclaimed: false,
    };

    const baseBatch: OnChainBatch = {
      batchNo: 1n,
      prevHeaderHash: ZERO_BYTES32,
      actionRoot: header.actionRoot,
      leafCount: 1,
      ciphertextHash: ctHash,
      submittedAt: 1200n,
      headerHash: signedBatch.headerHash,
      operator: OPERATOR,
      challenged: false,
      finalized: true,
      challengeDeadline: 1300n,
      windowEndsAt: 1300n,
      status: "final",
    };

    const makeClient = (
      overrides?: Partial<{
        mandate: OnChainMandate;
        batch: OnChainBatch;
        paid: boolean;
      }>,
    ): ReceiptChainReader => ({
      async getMandate() {
        return overrides?.mandate ?? baseMandate;
      },
      async getBatch() {
        return overrides?.batch ?? baseBatch;
      },
      async isLeafPaid() {
        return overrides?.paid ?? true;
      },
    });

    // All 7 pass
    const seen: number[] = [];
    const okRes = await verifyReceipt(receipt, makeClient(), {
      mandate: signedMandate,
      batch: signedBatch,
      operatorKey: opKeys.dsa.publicKey,
      nowSeconds: 1500n,
      onCheck(c) {
        seen.push(c.id);
      },
    });
    expect(seen).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(okRes.checks.every((c) => c.ok === true)).toBe(true);

    // Check 1 fail: missing mandate
    const f1 = await verifyReceipt(
      receipt,
      makeClient({ mandate: { ...baseMandate, userKey: "0x" } }),
    );
    expect(f1.checks[0]?.ok).toBe(false);

    // Check 2 fail: wrong operator key
    const f2 = await verifyReceipt(receipt, makeClient(), {
      batch: signedBatch,
      operatorKey: userKeys.dsa.publicKey,
    });
    expect(f2.checks[1]?.ok).toBe(false);

    // Check 3 fail: wrong actionRoot
    const f3 = await verifyReceipt(
      receipt,
      makeClient({ batch: { ...baseBatch, actionRoot: ZERO_BYTES32 } }),
    );
    expect(f3.checks[2]?.ok).toBe(false);

    // Check 4 fail: ciphertextHash mismatch
    const f4 = await verifyReceipt(receipt, makeClient(), {
      expectedCiphertextHash: ZERO_BYTES32,
    });
    expect(f4.checks[3]?.ok).toBe(false);

    // Check 5 fail: challenged
    const f5 = await verifyReceipt(
      receipt,
      makeClient({ batch: { ...baseBatch, challenged: true } }),
    );
    expect(f5.checks[4]?.ok).toBe(false);

    // Check 6 fail: not finalized
    const f6 = await verifyReceipt(
      receipt,
      makeClient({ batch: { ...baseBatch, finalized: false } }),
    );
    expect(f6.checks[5]?.ok).toBe(false);

    // Check 7 fail: withdrawal unpaid
    const f7 = await verifyReceipt(receipt, makeClient({ paid: false }));
    expect(f7.checks[6]?.ok).toBe(false);
  });
});
