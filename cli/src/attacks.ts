/**
 * Adversarial checks for the README table. Each contract-level attack is run as an
 * eth_call against KageSettlement (the SDK simulates every write before sending), so a
 * revert costs no gas and leaves no failed transactions behind. The replay check goes
 * through the operator's demo endpoint and the real watchtower.
 */
import { keccak256, toHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  buildBatch,
  buildMandate,
  buildTree,
  createKageClient,
  decodeBatchPayload,
  encodeBatchAad,
  generateKeys,
  KageTxError,
  openEnvelope,
  signBatch,
  signMandate,
  ZERO_BYTES32,
  type Hex,
  type KageClient,
  type PqSecretKey,
  type SignedLeaf,
} from "@kage/sdk";
import { loadKeyFile } from "@kage/sdk/node";
import { makeCtx, units } from "./lib/common.js";
import { loadEnv, parseFlags } from "./lib/env.js";
import { DemoFailure, narrate, waitFor } from "./lib/narrate.js";
import { RunLog } from "./lib/runlog.js";
import type { WatchtowerAlert } from "./lib/services.js";

interface Outcome {
  attack: string;
  expected: string;
  result: string;
  ok: boolean;
}

function revertName(err: unknown): string {
  if (err instanceof KageTxError && err.reason) return err.reason;
  return err instanceof Error ? err.message.split("\n")[0]!.slice(0, 120) : String(err);
}

async function expectRevert(
  outcomes: Outcome[],
  attack: string,
  expected: string[],
  fn: () => Promise<unknown>,
): Promise<void> {
  try {
    await fn();
    outcomes.push({ attack, expected: expected.join(" | "), result: "did NOT revert", ok: false });
    narrate.breach(`${attack}: did NOT revert`);
  } catch (err) {
    if (err instanceof DemoFailure) throw err;
    const name = revertName(err);
    const ok = expected.some((e) => name.includes(e));
    outcomes.push({ attack, expected: expected.join(" | "), result: name, ok });
    if (ok) narrate.ok(`reverted: ${name}  · ${attack}`);
    else narrate.breach(`${attack}: reverted with ${name}, expected ${expected.join(" or ")}`);
  }
}

/** Decrypts a posted batch payload with the operator's ML-KEM key (it is a member). */
async function batchLeaves(
  client: KageClient,
  kemSecret: Parameters<typeof openEnvelope>[1],
  batchNo: bigint,
  ciphertext: Uint8Array,
): Promise<SignedLeaf[]> {
  const prev = batchNo > 1n ? (await client.getBatch(batchNo - 1n)).headerHash : ZERO_BYTES32;
  const plain = await openEnvelope(ciphertext, kemSecret, encodeBatchAad(batchNo, prev));
  return decodeBatchPayload(plain).leaves;
}

async function main(): Promise<void> {
  const flags = parseFlags();
  const env = loadEnv(flags.network);
  const ctx = makeCtx(env);
  const log = new RunLog(env, "attacks", flags.log);
  const outcomes: Outcome[] = [];
  narrate.title(`Kage · adversarial checks · ${env.network}`);

  try {
    if (!env.operatorPrivateKey) throw new DemoFailure("OPERATOR_PRIVATE_KEY is needed to probe submitBatch");
    const opKeys = await loadKeyFile(env.operatorKeysFile);
    const opClient = createKageClient({
      rpcUrl: env.rpcUrl,
      chainId: env.chainId,
      settlementAddress: env.settlement,
      account: privateKeyToAccount(env.operatorPrivateKey),
      deployBlock: env.deployBlock,
    });
    const domain = { chainId: env.chainId, settlementAddress: env.settlement };

    let info = await ctx.user.getOperatorInfo();
    if (info.bond < info.minBond) {
      narrate.warn("Operator unbonded (slashed by the attack run); re-bonding so submitBatch probes reach the signature checks");
      await ctx.operator.demo("rebond");
      info = await ctx.user.getOperatorInfo();
    }

    const probe = async (opts: { prev?: Hex; badCiphertext?: boolean; signer?: PqSecretKey }) => {
      const head = await ctx.user.getHead();
      const ct = new Uint8Array(64).map((_, i) => i + 1);
      const leafHash = keccak256(toHex("probe-leaf"));
      const header = buildBatch({
        batchNo: head.batchNo + 1n,
        prevHeaderHash: opts.prev ?? head.headerHash,
        leaves: [{ hash: leafHash } as SignedLeaf],
        ciphertextHash: opts.badCiphertext ? keccak256(toHex("something else")) : keccak256(ct),
        submittedAt: (await ctx.user.getChainTime()) - 2n,
      });
      const signed = await signBatch(header, [], opts.signer ?? opKeys.dsa.secretKey, domain);
      return opClient.submitBatch(signed, { operatorKey: opKeys.dsa.publicKey, ciphertext: ct });
    };

    narrate.step("Batch submission");
    const intruder = await generateKeys();
    await expectRevert(outcomes, "Forged operator signature on a batch header", ["BadSignature"], () =>
      probe({ signer: intruder.dsa.secretKey }),
    );
    await expectRevert(outcomes, "Wrong prevHeaderHash (forked history)", ["WrongPrevHeader"], () =>
      probe({ prev: keccak256(toHex("not the head")) }),
    );
    await expectRevert(outcomes, "Ciphertext does not match header.ciphertextHash", ["CiphertextMismatch"], () =>
      probe({ badCiphertext: true }),
    );

    narrate.step("Mandate registration");
    const userKeys = await loadKeyFile(env.userKeysFile);
    const agentKeys = await generateKeys();
    const now = await ctx.user.getChainTime();
    const forged = await signMandate(
      buildMandate({
        userKey: userKeys.dsa.publicKey,
        agentKey: agentKeys.dsa.publicKey,
        asset: env.asset,
        recipients: [env.supplierA],
        perTxCap: units(1),
        totalCap: units(1),
        validFrom: now - 60n,
        expiresAt: now + 3600n,
      }),
      intruder.dsa.secretKey, // signed by someone who is not the user
      domain,
    );
    await expectRevert(outcomes, "Forged user signature on a mandate", ["BadSignature"], () =>
      ctx.user.registerMandate(forged, { approve: false }),
    );

    narrate.step("Withdrawals and challenges (using batches from the demo runs)");
    const events = await ctx.user.scanEvents({ fromBlock: env.deployBlock });
    const paid = events.filter((e) => e.eventName === "Withdrawn").pop();
    if (paid && paid.eventName === "Withdrawn") {
      const ct = await ctx.user.getBatchCiphertext(paid.batchNo);
      const leaves = ct ? await batchLeaves(ctx.user, opKeys.kem.secretKey, paid.batchNo, ct) : [];
      const idx = leaves.findIndex((l) => l.hash.toLowerCase() === paid.leafHash.toLowerCase());
      if (idx >= 0) {
        const tree = buildTree(leaves.map((l) => l.hash));
        await expectRevert(outcomes, "Double withdrawal of a paid leaf", ["AlreadyPaid"], () =>
          ctx.user.withdraw(paid.batchNo, idx, leaves[idx]!, tree.proof(idx)),
        );
        await expectRevert(outcomes, "Challenge after the window (batch already final)", ["NotPending", "WindowClosed"], () =>
          ctx.user.challengeViolation({
            batchNo: paid.batchNo,
            violationCode: "V2",
            leafIndex: idx,
            leaf: leaves[idx]!,
            proof: tree.proof(idx),
          }),
        );
      }
    } else {
      narrate.warn("No paid leaf yet: run npm run demo:honest first to probe double withdrawal and late challenges");
    }

    const rejectedEv = events.filter((e) => e.eventName === "BatchRejected").pop();
    if (rejectedEv && rejectedEv.eventName === "BatchRejected") {
      // The rejected submission's ciphertext: the CiphertextPosted for that batch number
      // emitted before the rejection.
      const posted = events.filter(
        (e) => e.eventName === "CiphertextPosted" && e.batchNo === rejectedEv.batchNo && e.blockNumber <= rejectedEv.blockNumber,
      ).pop();
      if (posted && posted.eventName === "CiphertextPosted") {
        const leaves = await batchLeaves(ctx.user, opKeys.kem.secretKey, rejectedEv.batchNo, Buffer.from(posted.ciphertext.slice(2), "hex"));
        const tree = buildTree(leaves.map((l) => l.hash));
        const idx = Math.max(0, leaves.findIndex((l) => l.hash.toLowerCase() === rejectedEv.leafHash.toLowerCase()));
        await expectRevert(outcomes, "Withdrawal from a rejected batch", ["NotPending", "BadProof"], () =>
          ctx.user.withdraw(rejectedEv.batchNo, idx, leaves[idx]!, tree.proof(idx)),
        );
      }
    } else {
      narrate.warn("No rejected batch yet: run npm run demo:attack first to probe withdrawals from rejected batches");
    }

    narrate.step("Replay through a compromised operator (/v1/demo/replay)");
    const before = new Set((await ctx.watchtower.alerts(200)).alerts.map((a) => a.id));
    try {
      await ctx.operator.demo("replay");
      const alert = await waitFor<WatchtowerAlert>("Watchtower inspects the replay batch", async () => {
        const fresh = (await ctx.watchtower.alerts(50)).alerts.filter((a) => !before.has(a.id));
        return fresh.find((a) => a.violation === "V5" && (a.kind === "breach-proven" || a.kind === "breach-unprovable"));
      }, { timeoutMs: 180_000, intervalMs: 2000 });
      const result =
        alert.kind === "breach-proven"
          ? `V5 challenge proven (${alert.txHash})`
          : "V5 detected off-chain; exact replay has the same leaf hash, so no on-chain proof exists, and paidLeaf blocks a second payout (AlreadyPaid)";
      outcomes.push({ attack: "Replay of an already-paid leaf", expected: "watchtower V5", result, ok: true });
      narrate.ok(`Replay: ${result}`);
      if (alert.kind === "breach-proven") log.tx("Replay challenge (V5)", alert.txHash);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      outcomes.push({ attack: "Replay of an already-paid leaf", expected: "watchtower V5", result: msg, ok: false });
      narrate.breach(`Replay: ${msg}`);
    }

    log.fact("outcomes", outcomes);
    const passed = outcomes.filter((o) => o.ok).length;
    process.stdout.write("\n| Attack | Result |\n|---|---|\n");
    for (const o of outcomes) process.stdout.write(`| ${o.attack} | ${o.ok ? "✓" : "✗"} ${o.result} |\n`);
    narrate.closing(`${passed}/${outcomes.length} attacks stopped`);
    log.save(passed === outcomes.length);
    process.exit(passed === outcomes.length ? 0 : 1);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!(err instanceof DemoFailure)) narrate.breach(msg);
    log.save(false, msg);
    process.exit(1);
  }
}

void main();
