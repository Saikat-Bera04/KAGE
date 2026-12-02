import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keccak256, toBytes } from "viem";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  buildMandate,
  encodeSignedLeafJson,
  generateKeys,
  nextLeaf,
  setPqMode,
  signLeaf,
  signMandate,
  toHexBytes,
  type Address,
  type KeyBundle,
  type SignedMandate,
} from "@kage/sdk";
import type { OperatorChain } from "../src/chain.js";
import type { OperatorConfig } from "../src/config.js";
import { processIntake } from "../src/intake.js";
import { OperatorStore } from "../src/store.js";

const ASSET: Address = "0x1111111111111111111111111111111111111111";
const RECIP_A: Address = "0x2222222222222222222222222222222222222222";
const EVIL_RECIP: Address = "0xa77AC40000000000000000000000000000000001";

const taskRef = (n: number) => keccak256(toBytes(`intake-task-${n}`));

describe("operator intake V1-V6", () => {
  let userKeys: KeyBundle;
  let agentKeys: KeyBundle;
  let otherKeys: KeyBundle;
  let mandate: SignedMandate;
  let tmpDir: string;

  beforeAll(async () => {
    setPqMode("mock");
    userKeys = await generateKeys();
    agentKeys = await generateKeys();
    otherKeys = await generateKeys();
    const now = BigInt(Math.floor(Date.now() / 1000));
    mandate = await signMandate(
      buildMandate({
        userKey: userKeys.dsa.publicKey,
        agentKey: agentKeys.dsa.publicKey,
        asset: ASSET,
        recipients: [RECIP_A],
        perTxCap: 100n,
        totalCap: 150n,
        validFrom: now - 60n,
        expiresAt: now + 3600n,
      }),
      userKeys.dsa.secretKey,
    );
  });

  afterEach(() => {
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
  });

  function makeHarness(revokedAt = 0n, expiresOffset = 3600n) {
    tmpDir = mkdtempSync(join(tmpdir(), "kage-op-intake-"));
    const store = new OperatorStore(tmpDir);
    const now = BigInt(Math.floor(Date.now() / 1000));
    const sdkMandate = {
      ...mandate,
      expiresAt: now + expiresOffset,
    };
    const chain = {
      async getMandateCached() {
        return {
          sdk: sdkMandate,
          onChain: {
            userKey: toHexBytes(mandate.userKey.bytes),
            agentKey: toHexBytes(mandate.agentKey.bytes),
            asset: mandate.asset,
            recipients: mandate.recipients,
            perTxCap: mandate.perTxCap,
            totalCap: mandate.totalCap,
            validFrom: mandate.validFrom,
            expiresAt: sdkMandate.expiresAt,
            revokedAt,
            active: true,
          },
          fetchedAt: Date.now(),
        };
      },
    } as unknown as OperatorChain;

    const config = {
      batchIntervalMs: 15_000,
    } as OperatorConfig;

    return { store, chain, config };
  }

  it("accepts an honest leaf and rejects V1 through V6 with exact codes", async () => {
    const { store, chain, config } = makeHarness();
    const agentHex = toHexBytes(agentKeys.dsa.publicKey.bytes);

    // Honest leaf
    const l1 = await signLeaf(
      nextLeaf(null, mandate, {
        recipient: RECIP_A,
        amount: 80n,
        taskRef: taskRef(1),
      }),
      agentKeys.dsa.secretKey,
    );
    const okRes = await processIntake(
      { leaf: encodeSignedLeafJson(l1), agentKey: agentHex },
      chain,
      store,
      config,
    );
    expect(okRes.ok).toBe(true);
    expect(store.state.queue).toHaveLength(1);

    // Idempotent re-post
    const idemRes = await processIntake(
      { leaf: encodeSignedLeafJson(l1), agentKey: agentHex },
      chain,
      store,
      config,
    );
    expect(idemRes.ok).toBe(true);
    expect(store.state.queue).toHaveLength(1);

    // V1: wrong signer
    const badV1 = await signLeaf(
      nextLeaf(l1, mandate, {
        recipient: RECIP_A,
        amount: 20n,
        taskRef: taskRef(2),
      }),
      otherKeys.dsa.secretKey,
    );
    const r1 = await processIntake(
      { leaf: encodeSignedLeafJson(badV1), agentKey: agentHex },
      chain,
      store,
      config,
    );
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.code).toBe("V1");

    // V2: unapproved recipient
    const badV2 = await signLeaf(
      nextLeaf(l1, mandate, {
        recipient: EVIL_RECIP,
        amount: 20n,
        taskRef: taskRef(3),
      }),
      agentKeys.dsa.secretKey,
    );
    const r2 = await processIntake(
      { leaf: encodeSignedLeafJson(badV2), agentKey: agentHex },
      chain,
      store,
      config,
    );
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.code).toBe("V2");

    // V3: over perTxCap (100)
    const badV3 = await signLeaf(
      nextLeaf(l1, mandate, {
        recipient: RECIP_A,
        amount: 101n,
        taskRef: taskRef(4),
      }),
      agentKeys.dsa.secretKey,
    );
    const r3 = await processIntake(
      { leaf: encodeSignedLeafJson(badV3), agentKey: agentHex },
      chain,
      store,
      config,
    );
    expect(r3.ok).toBe(false);
    if (!r3.ok) expect(r3.code).toBe("V3");

    // V4: over totalCap (80 + 80 = 160 > 150)
    const badV4 = await signLeaf(
      nextLeaf(l1, mandate, {
        recipient: RECIP_A,
        amount: 80n,
        taskRef: taskRef(5),
      }),
      agentKeys.dsa.secretKey,
    );
    const r4 = await processIntake(
      { leaf: encodeSignedLeafJson(badV4), agentKey: agentHex },
      chain,
      store,
      config,
    );
    expect(r4.ok).toBe(false);
    if (!r4.ok) expect(r4.code).toBe("V4");

    // V5: wrong seq (starting from null again instead of l1)
    const badV5 = await signLeaf(
      nextLeaf(null, mandate, {
        recipient: RECIP_A,
        amount: 20n,
        taskRef: taskRef(6),
      }),
      agentKeys.dsa.secretKey,
    );
    const r5 = await processIntake(
      { leaf: encodeSignedLeafJson(badV5), agentKey: agentHex },
      chain,
      store,
      config,
    );
    expect(r5.ok).toBe(false);
    if (!r5.ok) expect(r5.code).toBe("V5");

    // V6: revoked mandate
    const h6 = makeHarness(BigInt(Math.floor(Date.now() / 1000) - 10));
    const badV6 = await signLeaf(
      nextLeaf(null, mandate, {
        recipient: RECIP_A,
        amount: 20n,
        taskRef: taskRef(7),
      }),
      agentKeys.dsa.secretKey,
    );
    const r6 = await processIntake(
      { leaf: encodeSignedLeafJson(badV6), agentKey: agentHex },
      h6.chain,
      h6.store,
      h6.config,
    );
    expect(r6.ok).toBe(false);
    if (!r6.ok) expect(r6.code).toBe("V6");
  });
});
