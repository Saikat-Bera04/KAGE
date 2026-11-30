import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leafSign } from "../src/cli/commands/leaf.js";
import { taskOpen, taskSeal } from "../src/cli/commands/task.js";
import {
  ciphertextHash,
  decodeSignedLeaf,
  fromHexBytes,
  generateKeys,
  hashBytes,
  nextLeaf,
  openTask,
  signLeaf,
  toHexBytes,
  verifyLeafSig,
  ZERO_BYTES32,
  type Hex,
  type KeyBundle,
} from "../src/index.js";
import { saveKeyFile } from "../src/node.js";

const SETTLEMENT = "0x5FbDB2315678afecb367f032d93F642f64180aa3" as const;
const DOMAIN = { chainId: 9800, settlementAddress: SETTLEMENT };
const MANDATE_ID = `0x${"11".repeat(32)}` as Hex;
const TASK_REF = `0x${"22".repeat(32)}` as Hex;
const SUPPLIER_A = "0xa11ce00000000000000000000000000000000001";
const CLI = resolve(__dirname, "../dist/cli/index.js");

describe("kage JSON commands", () => {
  let agent: KeyBundle;
  let tmp: string;
  let keysPath: string;

  beforeAll(async () => {
    agent = await generateKeys();
    tmp = mkdtempSync(join(tmpdir(), "kage-cli-"));
    keysPath = await saveKeyFile(join(tmp, "agent.json"), agent, { force: true });
  });
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  function cli(args: string[], stdin: unknown, env: Record<string, string> = {}) {
    const res = spawnSync(process.execPath, [CLI, ...args], {
      input: typeof stdin === "string" ? stdin : JSON.stringify(stdin),
      encoding: "utf8",
      cwd: tmp,
      env: { ...process.env, NO_COLOR: "1", PQ_MODE: "real", ...env },
    });
    const lines = res.stdout.trim().split("\n");
    return { status: res.status, lines, json: JSON.parse(lines[lines.length - 1] ?? "null") };
  }

  describe("task seal / task open", () => {
    it("seals to the agent key and opens back to the same text and taskRef", async () => {
      const sealed = await taskSeal(
        { text: "Pay Supplier A 180 and Supplier B 220 for November." },
        agent.kem.publicKey,
      );
      expect(sealed.envelope).toMatch(/^0x[0-9a-f]+$/);
      expect(sealed.taskRef).toBe(ciphertextHash(fromHexBytes(sealed.envelope)));

      const opened = await taskOpen({ envelope: sealed.envelope }, agent);
      expect(opened).toEqual({
        taskRef: sealed.taskRef,
        text: "Pay Supplier A 180 and Supplier B 220 for November.",
      });
    });

    it("rejects a non-member key", async () => {
      const other = await generateKeys();
      const sealed = await taskSeal({ text: "secret" }, agent.kem.publicKey);
      await expect(taskOpen({ envelope: sealed.envelope }, other)).rejects.toThrow();
    });

    it.runIf(existsSync(CLI))("works end to end through the CLI binary", () => {
      const sealed = cli(["task", "seal", "--to-keys", keysPath], { text: "hello agent" });
      expect(sealed.status).toBe(0);
      expect(sealed.lines).toHaveLength(1); // exactly one JSON object, no banner
      expect(Object.keys(sealed.json).sort()).toEqual(["envelope", "taskRef"]);

      const opened = cli(["task", "open", "--keys", keysPath], { envelope: sealed.json.envelope });
      expect(opened.status).toBe(0);
      expect(opened.json).toEqual({ taskRef: sealed.json.taskRef, text: "hello agent" });
    });

    it.runIf(existsSync(CLI))("reports errors as JSON with exit code 1", () => {
      const bad = cli(["task", "open", "--keys", keysPath], { envelope: "nope" });
      expect(bad.status).toBe(1);
      expect(bad.json.error.code).toBe("VALIDATION_ERROR");
      expect(typeof bad.json.error.message).toBe("string");

      const notJson = cli(["task", "seal", "--to-keys", keysPath], "{not json");
      expect(notJson.status).toBe(1);
      expect(notJson.json.error.code).toBe("VALIDATION_ERROR");
    });
  });

  describe("leaf sign", () => {
    it("signs seq 1 exactly like nextLeaf + signLeaf, bound to the settlement domain", async () => {
      const out = await leafSign(
        {
          mandateId: MANDATE_ID,
          recipient: SUPPLIER_A,
          amount: "180000000",
          taskRef: TASK_REF,
          next: { seq: "1", prevLeafHash: ZERO_BYTES32, spentAfter: "0" },
        },
        agent,
        DOMAIN,
      );
      const leaf = decodeSignedLeaf(out.leaf);
      expect(leaf.seq).toBe(1n);
      expect(leaf.spentAfter).toBe(180_000_000n);
      expect(out.agentKey).toBe(toHexBytes(agent.dsa.publicKey.bytes));
      expect(verifyLeafSig(leaf, agent.dsa.publicKey, DOMAIN)).toBe(true);
      // Bound to the domain: does not verify for another settlement contract
      expect(
        verifyLeafSig(leaf, agent.dsa.publicKey, {
          chainId: 9800,
          settlementAddress: "0x000000000000000000000000000000000000dEaD",
        }),
      ).toBe(false);
    });

    it("chains on the operator's next tip (seq, prevLeafHash, spentAfter)", async () => {
      const first = await signLeaf(
        nextLeaf(null, { id: MANDATE_ID } as never, {
          recipient: SUPPLIER_A,
          amount: 180n,
          taskRef: TASK_REF,
        }),
        agent.dsa.secretKey,
        DOMAIN,
      );
      const out = await leafSign(
        {
          mandateId: MANDATE_ID,
          recipient: "0xb0b0000000000000000000000000000000000002",
          amount: "220",
          taskRef: TASK_REF,
          next: { seq: "2", prevLeafHash: first.hash, spentAfter: "180" },
        },
        agent,
        DOMAIN,
      );
      const leaf = decodeSignedLeaf(out.leaf);
      expect(leaf.seq).toBe(2n);
      expect(leaf.prevLeafHash).toBe(first.hash);
      expect(leaf.spentAfter).toBe(400n);
    });

    it("rejects malformed input", async () => {
      const base = {
        mandateId: MANDATE_ID,
        recipient: SUPPLIER_A,
        amount: "1",
        taskRef: TASK_REF,
        next: { seq: "1", prevLeafHash: ZERO_BYTES32, spentAfter: "0" },
      };
      await expect(leafSign({ ...base, amount: "1.5" }, agent, DOMAIN)).rejects.toThrow(/amount/);
      await expect(leafSign({ ...base, recipient: "0x123" }, agent, DOMAIN)).rejects.toThrow(
        /recipient/,
      );
      await expect(
        leafSign({ ...base, next: { ...base.next, spentAfter: "5" } }, agent, DOMAIN),
      ).rejects.toThrow(/seq 1/);
    });

    it.runIf(existsSync(CLI))("works through the CLI and requires the settlement address", () => {
      const input = {
        mandateId: MANDATE_ID,
        recipient: SUPPLIER_A,
        amount: "40",
        taskRef: TASK_REF,
        next: { seq: "1", prevLeafHash: ZERO_BYTES32, spentAfter: "0" },
      };
      const missing = cli(["leaf", "sign", "--keys", keysPath], input, {
        KAGE_SETTLEMENT_ADDRESS: "",
      });
      expect(missing.status).toBe(1);
      expect(missing.json.error.message).toMatch(/KAGE_SETTLEMENT_ADDRESS/);

      const ok = cli(["leaf", "sign", "--keys", keysPath, "--address", SETTLEMENT], input);
      expect(ok.status).toBe(0);
      expect(ok.json.agentKey).toBe(toHexBytes(agent.dsa.publicKey.bytes));
      expect(hashBytes(fromHexBytes(ok.json.agentKey))).toBe(hashBytes(agent.dsa.publicKey.bytes));
      expect(verifyLeafSig(decodeSignedLeaf(ok.json.leaf), agent.dsa.publicKey, DOMAIN)).toBe(true);
    });
  });

  it("openTask is the primitive under task open", async () => {
    const sealed = await taskSeal({ text: "x" }, agent.kem.publicKey);
    expect(await openTask(fromHexBytes(sealed.envelope), agent.kem.secretKey)).toBe("x");
  });
});
