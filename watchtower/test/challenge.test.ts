import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keccak256, toBytes } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildBatch,
  buildChallenge,
  buildMandate,
  generateKeys,
  hashHeader,
  nextLeaf,
  setPqMode,
  signLeaf,
  signMandate,
  ZERO_BYTES32,
  type Address,
  type KageClient,
} from "@kage/sdk";
import { submitChallenge } from "../src/challenge.js";
import { createLogger } from "../src/log.js";
import { WatchtowerStore, type WatchedBatch } from "../src/store.js";

const ASSET: Address = "0x1111111111111111111111111111111111111111";
const EVIL_RECIP: Address = "0xa77AC40000000000000000000000000000000001";

describe("watchtower challenge", () => {
  let tmpDir = "";

  afterEach(() => {
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
  });

  it("does not send a transaction when the dry run fails", async () => {
    setPqMode("mock");
    tmpDir = mkdtempSync(join(tmpdir(), "kage-wt-chal-"));
    const user = await generateKeys();
    const agent = await generateKeys();
    const now = BigInt(Math.floor(Date.now() / 1000));
    const mandate = await signMandate(
      buildMandate({
        userKey: user.dsa.publicKey,
        agentKey: agent.dsa.publicKey,
        asset: ASSET,
        recipients: ["0x2222222222222222222222222222222222222222"],
        perTxCap: 100n,
        totalCap: 500n,
        validFrom: now,
        expiresAt: now + 3600n,
      }),
      user.dsa.secretKey,
    );
    const leaf = await signLeaf(
      nextLeaf(null, mandate, {
        recipient: EVIL_RECIP,
        amount: 50n,
        taskRef: keccak256(toBytes("t")),
      }),
      agent.dsa.secretKey,
    );
    const header = buildBatch({
      batchNo: 1n,
      leaves: [leaf],
      ciphertextHash: keccak256(toBytes("ct")),
      submittedAt: now,
    });
    const signedBatch = {
      header,
      headerHash: hashHeader(header),
      operatorSig: { alg: "ML-DSA-87" as const, bytes: new Uint8Array(4627) },
      leaves: [leaf],
    };
    const violation = {
      code: "V2" as const,
      leafIndex: 0,
      reason: "unapproved recipient",
    };
    const args = buildChallenge(violation, signedBatch);

    const challengeViolation = vi.fn();
    const client = {
      publicClient: {
        async getGasPrice() {
          return 1_000_000_000n;
        },
      },
      async getBatch() {
        return { challenged: false, finalized: false };
      },
      async dryRunChallenge() {
        return {
          ok: false,
          errorName: "ChallengeFailed",
          reason: "ChallengeFailed",
        };
      },
      challengeViolation,
    } as unknown as KageClient;

    const store = new WatchtowerStore(tmpDir);
    const batch: WatchedBatch = {
      batchNo: 1n,
      header,
      headerHash: signedBatch.headerHash,
      operator: "0x4444444444444444444444444444444444444444",
      status: "pending",
      windowEndsAt: now + 600n,
      submitTxHash: ZERO_BYTES32,
      member: true,
      inspected: true,
      leaves: [leaf],
      agentKeys: {},
    };

    const sent = await submitChallenge({
      batch,
      violations: [violation],
      challenges: [args],
      client,
      store,
      log: createLogger("watchtower", "json"),
    });

    expect(sent).toBe(false);
    expect(challengeViolation).not.toHaveBeenCalled();
  });
});
