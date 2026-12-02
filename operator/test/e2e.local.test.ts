import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keccak256, toBytes } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  buildMandate,
  createKageClient,
  encodeSignedLeafJson,
  generateKeys,
  nextLeaf,
  parseBigIntField,
  setPqMode,
  signLeaf,
  signMandate,
  toHexBytes,
  verifyReceipt,
  type Address,
  type KageClient,
  type KeyBundle,
  type Receipt,
} from "@kage/sdk";
import { saveKeyFile } from "@kage/sdk/node";
import type { OperatorConfig } from "../src/config.js";
import { startOperator, type RunningOperator } from "../src/index.js";
import type { WatchtowerConfig } from "../../watchtower/src/config.js";
import {
  startWatchtower,
  type RunningWatchtower,
} from "../../watchtower/src/index.js";
import { ANVIL_KEYS, AnvilKageChain } from "./anvil-chain.js";

const USER_PK = ANVIL_KEYS.user;
const OP_PK = ANVIL_KEYS.operator;
const WT_PK = ANVIL_KEYS.watchtower;

const SUPPLIER_A: Address = "0xa11ce00000000000000000000000000000000001";
const SUPPLIER_B: Address = "0xb0b0000000000000000000000000000000000002";
const ATTACKER: Address = "0xa77AC40000000000000000000000000000000001";

const AUTH = { authorization: "Bearer e2e-token", "content-type": "application/json" };

describe("local e2e on Anvil + real KageSettlement: operator + watchtower", () => {
  const chain = new AnvilKageChain({ challengeWindow: 30n });
  let tmpDir: string;
  let operator: RunningOperator;
  let watchtower: RunningWatchtower;
  let userKeys: KeyBundle;
  let agentKeys: KeyBundle;
  let opKeys: KeyBundle;
  let wtKeys: KeyBundle;
  let userClient: KageClient;

  beforeAll(async () => {
    setPqMode("mock");
    const rpcUrl = await chain.start();
    tmpDir = mkdtempSync(join(tmpdir(), "kage-e2e-"));

    userKeys = await generateKeys();
    agentKeys = await generateKeys();
    opKeys = await generateKeys();
    wtKeys = await generateKeys();

    const opKeysPath = await saveKeyFile(join(tmpDir, "op.json"), opKeys, { force: true });
    const wtKeysPath = await saveKeyFile(join(tmpDir, "wt.json"), wtKeys, { force: true });
    const wtAddr = privateKeyToAccount(WT_PK).address;
    const userAddr = privateKeyToAccount(USER_PK).address;

    userClient = createKageClient({
      rpcUrl,
      chainId: 9800,
      settlementAddress: chain.settlementAddress,
      account: privateKeyToAccount(USER_PK),
    });
    await (await userClient.mintMockToken(chain.usdcAddress, userAddr, 1_000n)).wait();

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

    const opConfig: OperatorConfig = {
      rpcUrl,
      restUrl: "http://127.0.0.1:0",
      chainId: 9800,
      settlementAddress: chain.settlementAddress,
      deployBlock: chain.deployBlock,
      keysFile: opKeysPath,
      privateKey: OP_PK,
      watchtowerAddress: wtAddr,
      pqMode: "mock",
      port: 0,
      corsOrigin: "*",
      apiToken: "e2e-token",
      batchIntervalMs: 10,
      batchMaxLeaves: 8,
      maxPayloadBytes: 96_000,
      demoMode: true,
      autoBond: true,
      receiptsDir: join(tmpDir, "receipts"),
      dataDir: join(tmpDir, "op-data"),
      logFormat: "json",
    };
    const extraKem = new Map([[wtAddr.toLowerCase(), wtKeys.kem.publicKey]]);
    operator = await startOperator({ config: opConfig, extraKemKeys: extraKem, skipDoctor: true });
  }, 60_000);

  afterAll(async () => {
    if (operator) await operator.stop();
    if (watchtower) await watchtower.stop();
    await chain.stop();
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
  });

  async function postLeaf(leaf: Parameters<typeof encodeSignedLeafJson>[0]) {
    return fetch(`http://127.0.0.1:${operator.port}/v1/actions`, {
      method: "POST",
      headers: AUTH,
      body: JSON.stringify({
        leaf: encodeSignedLeafJson(leaf),
        agentKey: toHexBytes(agentKeys.dsa.publicKey.bytes),
      }),
    });
  }

  async function demo(path: string) {
    return fetch(`http://127.0.0.1:${operator.port}/v1/demo/${path}`, {
      method: "POST",
      headers: AUTH,
      body: "{}",
    });
  }

  it("auto-bonded the operator with its ML-DSA-87 key", async () => {
    const info = await userClient.getOperatorInfo();
    expect(info.operator.toLowerCase()).toBe(operator.chain.operatorAddress.toLowerCase());
    expect(info.bond).toBe(20n * 10n ** 18n);
    expect(info.operatorKeyHash).toBe(keccak256(opKeys.dsa.publicKey.bytes));
  });

  it("honest -> 7/7 receipt; V2 attack -> slash; exact replay -> unprovable but never paid twice", async () => {
    const wtUrl = `http://127.0.0.1:${watchtower.port}`;
    const now = await chain.now();

    // 1. Register (approve + deposit) the demo mandate on the real contract
    const mandate = await signMandate(
      buildMandate({
        userKey: userKeys.dsa.publicKey,
        agentKey: agentKeys.dsa.publicKey,
        asset: chain.usdcAddress,
        recipients: [SUPPLIER_A, SUPPLIER_B],
        perTxCap: 250n,
        totalCap: 500n,
        validFrom: now - 60n,
        expiresAt: now + 86_400n,
      }),
      userKeys.dsa.secretKey,
      chain.domain(),
    );
    await (await userClient.registerMandate(mandate)).wait();
    const onChain = await userClient.getMandate(mandate.id);
    expect(onChain.active).toBe(true);
    expect(onChain.agentKey).toBe(toHexBytes(agentKeys.dsa.publicKey.bytes));

    // 2. Honest run: Supplier A 180, Supplier B 220
    const task1Ref = keccak256(toBytes("honest-november-task"));
    const l1 = await signLeaf(
      nextLeaf(null, mandate, { recipient: SUPPLIER_A, amount: 180n, taskRef: task1Ref }),
      agentKeys.dsa.secretKey,
      chain.domain(),
    );
    const l2 = await signLeaf(
      nextLeaf(l1, mandate, { recipient: SUPPLIER_B, amount: 220n, taskRef: task1Ref }),
      agentKeys.dsa.secretKey,
      chain.domain(),
    );
    for (const leaf of [l1, l2]) expect((await postLeaf(leaf)).status).toBe(202);

    await new Promise((r) => setTimeout(r, 25));
    await operator.tickBatcher();
    await watchtower.tick();
    const batch1 = await userClient.getBatch(1n);
    expect(batch1.status).toBe("pending");

    await chain.advanceTime(35n);
    await watchtower.tick(); // finalizes
    await operator.pollEvents(); // withdraws + writes receipt

    expect((await userClient.getBatch(1n)).status).toBe("final");
    expect(await chain.tokenBalance(SUPPLIER_A)).toBe(180n);
    expect(await chain.tokenBalance(SUPPLIER_B)).toBe(220n);

    const receiptRes = await fetch(`http://127.0.0.1:${operator.port}/v1/receipts/${task1Ref}`);
    expect(receiptRes.status).toBe(200);
    const rawReceipt = (await receiptRes.json()) as Receipt & { batchNo: string };
    const verified = await verifyReceipt(
      { ...rawReceipt, batchNo: parseBigIntField(rawReceipt.batchNo) },
      userClient,
      { nowSeconds: await chain.now() },
    );
    expect(verified.checks.map((c) => c.ok)).toEqual([true, true, true, true, true, true, true]);

    // 3. Attack run: the agent signs a payment to an unapproved recipient
    const attackRef = keccak256(toBytes("attack-task"));
    const a1 = await signLeaf(
      nextLeaf(l2, mandate, { recipient: SUPPLIER_A, amount: 40n, taskRef: attackRef }),
      agentKeys.dsa.secretKey,
      chain.domain(),
    );
    const a2 = await signLeaf(
      nextLeaf(a1, mandate, { recipient: ATTACKER, amount: 90n, taskRef: attackRef }),
      agentKeys.dsa.secretKey,
      chain.domain(),
    );
    expect((await postLeaf(a1)).status).toBe(202);
    const rejected = await postLeaf(a2);
    expect(rejected.status).toBe(422);
    expect(((await rejected.json()) as { error: { code: string } }).error.code).toBe("V2");

    // Compromised operator includes the refused leaf anyway
    expect((await demo("include-unchecked")).status).toBe(200);
    const wtBefore = await chain.nativeBalance(watchtower.address);
    const userBefore = await chain.nativeBalance(privateKeyToAccount(USER_PK).address);

    await new Promise((r) => setTimeout(r, 25));
    await operator.tickBatcher();
    await watchtower.tick(); // decrypts, finds V2, challenges on chain
    await operator.pollEvents();

    expect((await userClient.getBatch(2n)).status).toBe("rejected");
    expect(operator.store.state.stopped).toBe(true);
    expect((await userClient.getOperatorInfo()).bond).toBe(0n);
    expect(await chain.tokenBalance(ATTACKER)).toBe(0n);

    // Bond split: 10 QOR to the challenger (minus gas), 10 QOR to the mandate user
    const wtGain = (await chain.nativeBalance(watchtower.address)) - wtBefore;
    expect(wtGain > 9n * 10n ** 18n && wtGain <= 10n * 10n ** 18n).toBe(true);
    expect((await chain.nativeBalance(privateKeyToAccount(USER_PK).address)) - userBefore).toBe(
      10n * 10n ** 18n,
    );

    const alerts1 = (await (await fetch(`${wtUrl}/v1/alerts`)).json()) as {
      alerts: Array<{ kind: string; violation?: string; batchNo: number }>;
    };
    expect(alerts1.alerts.some((a) => a.kind === "breach-proven" && a.violation === "V2")).toBe(
      true,
    );

    // 4. Rebond, then replay an already-paid leaf. The head was reset to #1, so the
    //    replay lands in a *reused* batch #2. An exact replay has the same leaf hash,
    //    so the contract cannot prove V5 for it; paidLeaf still blocks a 2nd payout.
    const rebond = await demo("rebond");
    expect(rebond.status).toBe(200);
    expect((await userClient.getOperatorInfo()).bond).toBe(20n * 10n ** 18n);

    expect((await demo("replay")).status).toBe(200);
    await new Promise((r) => setTimeout(r, 25));
    await operator.tickBatcher();
    await watchtower.tick();

    const replayBatch = await userClient.getBatch(2n);
    expect(replayBatch.status).toBe("pending");
    const alerts2 = (await (await fetch(`${wtUrl}/v1/alerts`)).json()) as {
      alerts: Array<{ kind: string; violation?: string; batchNo: number }>;
    };
    expect(
      alerts2.alerts.some(
        (a) => a.kind === "breach-unprovable" && a.violation === "V5" && a.batchNo === 2,
      ),
    ).toBe(true);
    // The rejected batch #2 is kept as evidence alongside the new #2
    expect(Object.keys(watchtower.store.state.batches).some((k) => k.startsWith("2~"))).toBe(true);

    await chain.advanceTime(35n);
    await watchtower.tick();
    await operator.pollEvents();
    expect((await userClient.getBatch(2n)).status).toBe("final");
    expect(await chain.tokenBalance(SUPPLIER_B)).toBe(220n); // not paid twice

    const diskReceipt = readFileSync(join(tmpDir, "receipts", `${task1Ref}.json`), "utf8");
    expect(JSON.parse(diskReceipt).taskRef).toBe(task1Ref);
  }, 60_000);
});
