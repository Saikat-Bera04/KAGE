import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keccak256, toBytes } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  buildBatch,
  buildMandate,
  createKageClient,
  encodeBatchAad,
  encodeBatchPayload,
  generateKeys,
  nextLeaf,
  sealFor,
  setPqMode,
  signBatch,
  signLeaf,
  signMandate,
  toHexBytes,
  ZERO_BYTES32,
  ciphertextHash,
  type Address,
  type KeyBundle,
} from "@kage/sdk";
import { saveKeyFile } from "@kage/sdk/node";
import { ANVIL_KEYS, AnvilKageChain } from "../../operator/test/anvil-chain.js";
import type { WatchtowerConfig } from "../src/config.js";
import { startWatchtower, type RunningWatchtower } from "../src/index.js";

const USER_PK = ANVIL_KEYS.user;
const OP_PK = ANVIL_KEYS.operator;
const WT_PK = ANVIL_KEYS.watchtower;

const RECIP_A: Address = "0xa11ce00000000000000000000000000000000001";
const ATTACKER: Address = "0xa77AC40000000000000000000000000000000001";

describe("watchtower local e2e: decrypt, challenge, finalize, alerts", () => {
  const chain = new AnvilKageChain({ challengeWindow: 30n });
  const domain = () => chain.domain();
  let tmpDir: string;
  let watchtower: RunningWatchtower;
  let userKeys: KeyBundle;
  let agentKeys: KeyBundle;
  let opKeys: KeyBundle;
  let wtKeys: KeyBundle;

  beforeAll(async () => {
    setPqMode("mock");
    const rpcUrl = await chain.start();
    tmpDir = mkdtempSync(join(tmpdir(), "kage-wt-e2e-"));

    userKeys = await generateKeys();
    agentKeys = await generateKeys();
    opKeys = await generateKeys();
    wtKeys = await generateKeys();

    const wtKeysPath = await saveKeyFile(join(tmpDir, "wt.json"), wtKeys, {
      force: true,
    });
    const opAddr = privateKeyToAccount(OP_PK).address;
    const wtAddr = privateKeyToAccount(WT_PK).address;

    const wtConfig: WatchtowerConfig = {
      rpcUrl,
      restUrl: "http://127.0.0.1:0",
      chainId: 9800,
      settlementAddress: chain.settlementAddress,
      deployBlock: chain.deployBlock,
      keysFile: wtKeysPath,
      privateKey: WT_PK,
      pqMode: "mock",
      port: 0,
      corsOrigin: "*",
      pollMs: 60_000,
      finalize: true,
      dataDir: join(tmpDir, "wt-data"),
      logFormat: "json",
    };
    watchtower = await startWatchtower({ config: wtConfig, skipDoctor: true });
  });

  afterAll(async () => {
    if (watchtower) await watchtower.stop();
    await chain.stop();
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
  });

  it("challenges V2 batch and finalizes clean batch after window", async () => {
    const userClient = createKageClient({
      rpcUrl: chain.rpcUrl,
      chainId: 9800,
      settlementAddress: chain.settlementAddress,
      account: privateKeyToAccount(USER_PK),
    });
    const opClient = createKageClient({
      rpcUrl: chain.rpcUrl,
      chainId: 9800,
      settlementAddress: chain.settlementAddress,
      account: privateKeyToAccount(OP_PK),
    });

    await (await opClient.bondOperator(20n * 10n ** 18n, opKeys.dsa.publicKey)).wait();
    const userAddr = privateKeyToAccount(USER_PK).address;
    await (await userClient.mintMockToken(chain.usdcAddress, userAddr, 1_000n)).wait();
    const now = await chain.now();
    const mandate = await signMandate(
      buildMandate({
        userKey: userKeys.dsa.publicKey,
        agentKey: agentKeys.dsa.publicKey,
        asset: chain.usdcAddress,
        recipients: [RECIP_A],
        perTxCap: 100n,
        totalCap: 500n,
        validFrom: now - 60n,
        expiresAt: now + 86_400n,
      }),
      userKeys.dsa.secretKey,
      domain(),
    );
    await (await userClient.registerMandate(mandate)).wait();

    // Batch 1: clean
    const l1 = await signLeaf(
      nextLeaf(null, mandate, {
        recipient: RECIP_A,
        amount: 50n,
        taskRef: keccak256(toBytes("wt-t1")),
      }),
      agentKeys.dsa.secretKey,
      domain(),
    );
    const p1 = encodeBatchPayload({
      batchNo: 1n,
      leaves: [l1],
      agentKeys: { [mandate.id]: toHexBytes(agentKeys.dsa.publicKey.bytes) },
    });
    const env1 = await sealFor(
      [opKeys.kem.publicKey, wtKeys.kem.publicKey],
      p1,
      encodeBatchAad(1n, ZERO_BYTES32),
    );
    const h1 = buildBatch({
      batchNo: 1n,
      prevHeaderHash: ZERO_BYTES32,
      leaves: [l1],
      ciphertextHash: ciphertextHash(env1),
      submittedAt: (await chain.now()) - 1n,
    });
    const b1 = await signBatch(h1, [l1], opKeys.dsa.secretKey, domain());
    await (
      await opClient.submitBatch(b1, {
        operatorKey: opKeys.dsa.publicKey,
        ciphertext: env1.bytes,
      })
    ).wait();

    await watchtower.tick();
    await chain.advanceTime(35n);
    await watchtower.tick();
    expect((await userClient.getBatch(1n)).finalized).toBe(true);
    expect(watchtower.store.state.alerts.some((a) => a.kind === "finalized")).toBe(true);

    // Batch 2: V2 violation
    const l2 = await signLeaf(
      nextLeaf(l1, mandate, {
        recipient: ATTACKER,
        amount: 30n,
        taskRef: keccak256(toBytes("wt-t2")),
      }),
      agentKeys.dsa.secretKey,
      domain(),
    );
    const p2 = encodeBatchPayload({
      batchNo: 2n,
      leaves: [l2],
      agentKeys: { [mandate.id]: toHexBytes(agentKeys.dsa.publicKey.bytes) },
    });
    const env2 = await sealFor(
      [opKeys.kem.publicKey, wtKeys.kem.publicKey],
      p2,
      encodeBatchAad(2n, b1.headerHash),
    );
    const h2 = buildBatch({
      batchNo: 2n,
      prevHeaderHash: b1.headerHash,
      leaves: [l2],
      ciphertextHash: ciphertextHash(env2),
      submittedAt: (await chain.now()) - 1n,
    });
    const b2 = await signBatch(h2, [l2], opKeys.dsa.secretKey, domain());
    await (
      await opClient.submitBatch(b2, {
        operatorKey: opKeys.dsa.publicKey,
        ciphertext: env2.bytes,
      })
    ).wait();

    await watchtower.tick();
    expect((await userClient.getBatch(2n)).challenged).toBe(true);
    const proven = watchtower.store.state.alerts.find((a) => a.kind === "breach-proven");
    expect(proven?.violation).toBe("V2");
    await watchtower.tick(); // the slash event lands in the challenge tx, seen next sync
    expect(watchtower.store.state.alerts.some((a) => a.kind === "slashed" && a.batchNo === 2)).toBe(true);

    const health = await (
      await fetch(`http://127.0.0.1:${watchtower.port}/health`)
    ).json();
    expect(health.ok).toBe(true);
    expect(health.batchesSeen).toBe(2);
    expect(health.member).toBe(true);
  }, 60_000);
});
