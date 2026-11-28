import { keccak256, toBytes } from "viem";
import { beforeAll, describe, expect, it } from "vitest";
import {
  buildBatch,
  buildChallenge,
  buildMandate,
  checkBatch,
  checkV1,
  checkV2,
  checkV3,
  checkV4,
  checkV5,
  checkV6,
  generateKeys,
  nextLeaf,
  signBatch,
  signLeaf,
  signMandate,
  type Address,
  type KeyBundle,
  type SignedBatch,
  type SignedLeaf,
  type SignedMandate,
} from "../src/index.js";

const ASSET: Address = "0x1111111111111111111111111111111111111111";
const RECIP_A: Address = "0x2222222222222222222222222222222222222222";
const RECIP_B: Address = "0x3333333333333333333333333333333333333333";
const EVIL_RECIP: Address = "0x9999999999999999999999999999999999999999";

const taskRef = (n: number) => keccak256(toBytes(`task-${n}`));

describe("checks V1-V6", () => {
  let userKeys: KeyBundle;
  let agentKeys: KeyBundle;
  let otherKeys: KeyBundle;
  let mandate: SignedMandate;
  let leaf1: SignedLeaf;
  let leaf2: SignedLeaf;
  let leaf3: SignedLeaf;
  let cleanBatch: SignedBatch;

  beforeAll(async () => {
    userKeys = await generateKeys();
    agentKeys = await generateKeys();
    otherKeys = await generateKeys();

    const m = buildMandate({
      userKey: userKeys.dsa.publicKey,
      agentKey: agentKeys.dsa.publicKey,
      asset: ASSET,
      recipients: [RECIP_A, RECIP_B],
      perTxCap: 100n,
      totalCap: 250n,
      validFrom: 1000n,
      expiresAt: 2000n,
    });
    mandate = await signMandate(m, userKeys.dsa.secretKey);

    const l1 = nextLeaf(null, mandate, {
      recipient: RECIP_A,
      amount: 80n,
      taskRef: taskRef(1),
    });
    leaf1 = await signLeaf(l1, agentKeys.dsa.secretKey);

    const l2 = nextLeaf(leaf1, mandate, {
      recipient: RECIP_B,
      amount: 90n,
      taskRef: taskRef(2),
    });
    leaf2 = await signLeaf(l2, agentKeys.dsa.secretKey);

    const l3 = nextLeaf(leaf2, mandate, {
      recipient: RECIP_A,
      amount: 80n,
      taskRef: taskRef(3),
    });
    leaf3 = await signLeaf(l3, agentKeys.dsa.secretKey);

    const header = buildBatch({
      batchNo: 1n,
      leaves: [leaf1, leaf2, leaf3],
      ciphertextHash: keccak256(toBytes("cipher")),
      submittedAt: 1500n,
    });
    cleanBatch = await signBatch(
      header,
      [leaf1, leaf2, leaf3],
      userKeys.dsa.secretKey,
    );
  });

  it("V1: passes valid agent sig and fails wrong signer", async () => {
    expect(checkV1(leaf1, mandate)).toBe(true);
    const bad = await signLeaf(
      nextLeaf(null, mandate, {
        recipient: RECIP_A,
        amount: 50n,
        taskRef: taskRef(99),
      }),
      otherKeys.dsa.secretKey,
    );
    expect(checkV1(bad, mandate)).toBe(false);
  });

  it("V2: passes allowed recipient and fails unlisted recipient", async () => {
    expect(checkV2(leaf1, mandate)).toBe(true);
    const bad = await signLeaf(
      nextLeaf(null, mandate, {
        recipient: EVIL_RECIP,
        amount: 50n,
        taskRef: taskRef(98),
      }),
      agentKeys.dsa.secretKey,
    );
    expect(checkV2(bad, mandate)).toBe(false);
  });

  it("V3: passes <= perTxCap and fails > perTxCap", async () => {
    expect(checkV3(leaf1, mandate)).toBe(true);
    const bad = await signLeaf(
      nextLeaf(null, mandate, {
        recipient: RECIP_A,
        amount: 101n,
        taskRef: taskRef(97),
      }),
      agentKeys.dsa.secretKey,
    );
    expect(checkV3(bad, mandate)).toBe(false);
  });

  it("V4: passes spentAfter <= totalCap and fails > totalCap", async () => {
    expect(checkV4(leaf3, mandate)).toBe(true); // 80 + 90 + 80 = 250
    const bad = await signLeaf(
      nextLeaf(leaf3, mandate, {
        recipient: RECIP_A,
        amount: 1n,
        taskRef: taskRef(96),
      }),
      agentKeys.dsa.secretKey,
    );
    expect(checkV4(bad, mandate)).toBe(false);
  });

  it("V5: passes valid chain and fails broken seq/prevLeafHash", async () => {
    expect(checkV5(null, leaf1)).toBe(true);
    expect(checkV5(leaf1, leaf2)).toBe(true);
    expect(checkV5(leaf1, leaf3)).toBe(false);
  });

  it("V6: passes within window and fails expired or revoked", () => {
    expect(checkV6(leaf1, mandate, 1500n)).toBe(true);
    expect(checkV6(leaf1, mandate, 2001n)).toBe(false);
    expect(checkV6(leaf1, mandate, 1500n, 1400n)).toBe(false);
  });

  it("checkBatch returns [] for clean 3-leaf batch and reports multiple violations in order", async () => {
    const mandates = new Map([[mandate.id, mandate]]);
    expect(checkBatch(cleanBatch, mandates)).toEqual([]);

    // Construct a batch with V2 on leaf 0 and V3 on leaf 1
    const bad0 = await signLeaf(
      nextLeaf(null, mandate, {
        recipient: EVIL_RECIP,
        amount: 50n,
        taskRef: taskRef(10),
      }),
      agentKeys.dsa.secretKey,
    );
    const bad1 = await signLeaf(
      nextLeaf(bad0, mandate, {
        recipient: RECIP_A,
        amount: 150n,
        taskRef: taskRef(11),
      }),
      agentKeys.dsa.secretKey,
    );
    const badHeader = buildBatch({
      batchNo: 2n,
      leaves: [bad0, bad1],
      ciphertextHash: keccak256(toBytes("bad")),
      submittedAt: 1500n,
    });
    const badBatch = await signBatch(
      badHeader,
      [bad0, bad1],
      userKeys.dsa.secretKey,
    );
    const violations = checkBatch(badBatch, mandates);
    expect(violations.map((v) => [v.code, v.leafIndex])).toEqual([
      ["V2", 0],
      ["V3", 1],
    ]);

    const challenge = buildChallenge(violations[0]!, badBatch);
    expect(challenge.violationCode).toBe("V2");
    expect(challenge.leafIndex).toBe(0);
    expect(challenge.proof.length).toBe(1);
  });
});
