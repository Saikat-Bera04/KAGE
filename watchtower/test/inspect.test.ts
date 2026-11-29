import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keccak256, toBytes } from "viem";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildBatch,
  buildMandate,
  buildTree,
  generateKeys,
  hashHeader,
  nextLeaf,
  setPqMode,
  signLeaf,
  signMandate,
  toHexBytes,
  ZERO_BYTES32,
  type Address,
  type KageClient,
} from "@kage/sdk";
import { inspectWatchedBatch, pickPriorityViolation } from "../src/inspect.js";
import { createLogger } from "../src/log.js";
import { WatchtowerStore } from "../src/store.js";

const ASSET: Address = "0x1111111111111111111111111111111111111111";
const RECIP: Address = "0x2222222222222222222222222222222222222222";
const EVIL_RECIP: Address = "0xA77ac40000000000000000000000000000000001";

describe("watchtower inspect", () => {
  let tmpDir = "";

  afterEach(() => {
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
  });

  it("picks V2 over V1 when both exist in a batch", async () => {
    setPqMode("mock");
    tmpDir = mkdtempSync(join(tmpdir(), "kage-wt-inspect-"));
    const user = await generateKeys();
    const agent = await generateKeys();
    const wrong = await generateKeys();
    const now = BigInt(Math.floor(Date.now() / 1000));

    const mandate = await signMandate(
      buildMandate({
        userKey: user.dsa.publicKey,
        agentKey: agent.dsa.publicKey,
        asset: ASSET,
        recipients: [RECIP],
        perTxCap: 100n,
        totalCap: 500n,
        validFrom: now - 60n,
        expiresAt: now + 3600n,
      }),
      user.dsa.secretKey,
    );

    // Leaf 0: V1 (wrong signer)
    const leafV1 = await signLeaf(
      nextLeaf(null, mandate, {
        recipient: RECIP,
        amount: 40n,
        taskRef: keccak256(toBytes("t1")),
      }),
      wrong.dsa.secretKey,
    );
    // Leaf 1: V2 (unapproved recipient, valid signer)
    const leafV2 = await signLeaf(
      nextLeaf(leafV1, mandate, {
        recipient: EVIL_RECIP,
        amount: 50n,
        taskRef: keccak256(toBytes("t2")),
      }),
      agent.dsa.secretKey,
    );

    const leaves = [leafV1, leafV2];
    const header = buildBatch({
      batchNo: 1n,
      prevHeaderHash: ZERO_BYTES32,
      leaves,
      ciphertextHash: keccak256(toBytes("ct")),
      submittedAt: now,
    });

    const store = new WatchtowerStore(tmpDir);
    const client = {
      async getMandate() {
        return {
          userKey: toHexBytes(mandate.userKey.bytes),
          agentKey: toHexBytes(mandate.agentKey.bytes),
          asset: mandate.asset,
          recipients: mandate.recipients,
          perTxCap: mandate.perTxCap,
          totalCap: mandate.totalCap,
          validFrom: mandate.validFrom,
          expiresAt: mandate.expiresAt,
          revokedAt: 0n,
          active: true,
        };
      },
    } as unknown as KageClient;

    const outcome = await inspectWatchedBatch(
      {
        batchNo: 1n,
        header,
        headerHash: hashHeader(header),
        operator: "0x4444444444444444444444444444444444444444",
        status: "pending",
        windowEndsAt: now + 600n,
        submitTxHash: ZERO_BYTES32,
        member: true,
        inspected: false,
        leaves,
        agentKeys: {},
      },
      client,
      store,
      createLogger("watchtower", "json"),
    );

    expect(outcome.kind).toBe("violations");
    if (outcome.kind === "violations") {
      expect(outcome.violations.map((v) => v.code)).toContain("V1");
      expect(outcome.violations.map((v) => v.code)).toContain("V2");
      expect(pickPriorityViolation(outcome.violations)?.code).toBe("V2");
      expect(outcome.challenges[0]?.violationCode).toBe("V2");
      expect(outcome.challenges[0]?.leafIndex).toBe(1);
    }

    // Also verify invalid actionRoot detection
    const badTree = buildTree([leafV1.hash]);
    const badOutcome = await inspectWatchedBatch(
      {
        batchNo: 2n,
        header: { ...header, batchNo: 2n, actionRoot: badTree.root },
        headerHash: hashHeader(header),
        operator: "0x4444444444444444444444444444444444444444",
        status: "pending",
        windowEndsAt: now + 600n,
        submitTxHash: ZERO_BYTES32,
        member: true,
        inspected: false,
        leaves,
        agentKeys: {},
      },
      client,
      store,
      createLogger("watchtower", "json"),
    );
    expect(badOutcome.kind).toBe("invalid-payload");
  });
});
