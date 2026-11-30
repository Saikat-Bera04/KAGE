import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { deriveUnifiedAccount, evmToQor, qorToEvm } from "@qorechain/sdk";
import { afterAll, describe, expect, it, vi } from "vitest";
import { accountSequence, loadKeyFile, loadKeyFileAccount, unifiedAccountFor } from "../src/node.js";

const CLI = resolve(__dirname, "../dist/cli/index.js");
const dir = mkdtempSync(resolve(tmpdir(), "kage-acct-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function kage(args: string[], env: Record<string, string> = {}) {
  const r = spawnSync(process.execPath, [CLI, ...args], {
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1", PQ_MODE: "real", KAGE_RPC_URL: "http://127.0.0.1:9", KAGE_REST_URL: "http://127.0.0.1:9", ...env },
  });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

describe("kage keygen (role account)", () => {
  const file = resolve(dir, "role.json");

  it("writes a mode-600 file whose 0x / qor1 / ML-DSA-87 key all come from its mnemonic", async () => {
    const r = kage(["keygen", "--out", file, "--json"]);
    expect(r.code).toBe(0);
    const pub = JSON.parse(r.out) as { evm: string; cosmos: string; hdPath: string };
    expect(pub.hdPath).toBe("m/44'/60'/0'/0/0");
    expect(pub.cosmos).toMatch(/^qor1[0-9a-z]{38}$/);
    expect(qorToEvm(pub.cosmos).toLowerCase()).toBe(pub.evm.toLowerCase());
    expect((statSync(file).mode & 0o777).toString(8)).toBe("600");
    // Only public values are printed.
    expect(r.out).not.toMatch(/mnemonic|secretKey|privateKey/);

    const info = (await loadKeyFileAccount(file))!;
    expect(info.mnemonic.split(" ")).toHaveLength(24);
    const keys = await loadKeyFile(file);
    const acc = await deriveUnifiedAccount(info.mnemonic, 0);
    expect(acc.evm).toBe(info.evm);
    expect(Buffer.from(acc.pqc.publicKey).equals(Buffer.from(keys.dsa.publicKey.bytes))).toBe(true);
    expect(keys.dsa.publicKey.bytes).toHaveLength(2592);
    expect(keys.kem.publicKey.bytes).toHaveLength(1568);
    await expect(unifiedAccountFor(info, keys.dsa.publicKey.bytes)).resolves.toMatchObject({ cosmos: info.cosmos });
  });

  it("refuses to overwrite without --force", () => {
    expect(kage(["keygen", "--out", file]).code).not.toBe(0);
  });

  it("detects a key file whose ML-DSA key or address is not the mnemonic's", async () => {
    const info = (await loadKeyFileAccount(file))!;
    const keys = await loadKeyFile(file);
    const other = new Uint8Array(keys.dsa.publicKey.bytes);
    other[0] ^= 1;
    await expect(unifiedAccountFor(info, other)).rejects.toThrow(/not the account's derived key/);
    await expect(unifiedAccountFor({ ...info, evm: "0x0000000000000000000000000000000000000001" }, keys.dsa.publicKey.bytes)).rejects.toThrow(/does not match/);
  });

  it("--pq-only writes no chain account, and register-key refuses such a file", async () => {
    const pq = resolve(dir, "pq.json");
    expect(kage(["keygen", "--out", pq, "--pq-only"]).code).toBe(0);
    expect(await loadKeyFileAccount(pq)).toBeNull();
    expect(JSON.parse(readFileSync(pq, "utf8")).account).toBeUndefined();
    const r = kage(["register-key", "--keys", pq, "--json"]);
    expect(r.code).toBe(1);
    expect(JSON.parse(r.out).error.code).toBe("NO_ACCOUNT");
  });
});

describe("kage address", () => {
  it("converts qor1 ↔ 0x both ways", () => {
    const evm = "0x90F79bf6EB2c4f870365E785982E1f101E93b906";
    const r = kage(["address", evm, "--json"]);
    const pair = JSON.parse(r.out) as { cosmos: string; evm: string };
    expect(pair.cosmos).toBe(evmToQor(evm));
    const back = JSON.parse(kage(["address", pair.cosmos, "--json"]).out) as { evm: string };
    expect(back.evm.toLowerCase()).toBe(evm.toLowerCase());
  });
});

describe("accountSequence (REST /cosmos/auth/v1beta1/accounts)", () => {
  it("reads base_account or a flat account, and explains a missing account", async () => {
    const answers: Array<[number, unknown]> = [
      [200, { account: { "@type": "/cosmos.auth.v1beta1.BaseAccount", account_number: "12", sequence: "3" } }],
      [200, { account: { base_account: { account_number: "7", sequence: "0" } } }],
      [404, {}],
    ];
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      const [status, body] = answers.shift()!;
      return new Response(JSON.stringify(body), { status });
    });
    await expect(accountSequence("http://rest", "qor1x")).resolves.toEqual({ accountNumber: 12n, sequence: 3n });
    await expect(accountSequence("http://rest", "qor1x")).resolves.toEqual({ accountNumber: 7n, sequence: 0n });
    await expect(accountSequence("http://rest", "qor1x")).rejects.toThrow(/send it some QOR first/);
    spy.mockRestore();
  });
});

void writeFileSync;
