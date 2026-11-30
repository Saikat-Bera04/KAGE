import {
  checkV5,
  decodeSignedLeaf,
  type Hex,
  type KeyBundle,
  type SignedLeaf,
} from "@kage/sdk";
import { ensureOperatorBond } from "./bond.js";
import type { OperatorChain } from "./chain.js";
import type { OperatorConfig } from "./config.js";
import type { Logger } from "./log.js";
import type { OperatorStore } from "./store.js";

export interface DemoResponse {
  status: number;
  body: Record<string, unknown>;
}

export async function handleDemoRoute(
  path: string,
  body: unknown,
  store: OperatorStore,
  config: OperatorConfig,
  log: Logger,
  ctx: { chain?: OperatorChain; keys?: KeyBundle } = {},
): Promise<DemoResponse> {
  if (path === "/v1/demo/rebond") {
    // After a slash: take the operator slot again and resume from the last
    // finalized state. Held / rejected leaves are dropped; the agent re-signs.
    if (!ctx.chain || !ctx.keys) {
      return {
        status: 500,
        body: { error: { code: "NOT_READY", message: "Chain client unavailable" } },
      };
    }
    const bonded = await ensureOperatorBond(ctx.chain, ctx.keys, log);
    const head = await ctx.chain.client.getHead();
    store.state.head = head;
    store.state.tips = { ...store.state.confirmedTips };
    store.state.queue = [];
    store.state.held = [];
    store.state.rejectedAtIntake = [];
    store.state.evilNextBatch = null;
    store.state.stopped = false;
    await store.save();
    log.info(`Operator resumed at head #${head.batchNo} (bond tx sent: ${bonded})`);
    return {
      status: 200,
      body: { ok: true, bonded, head: { batchNo: head.batchNo.toString(10), headerHash: head.headerHash } },
    };
  }

  if (path === "/v1/demo/include-unchecked") {
    store.state.evilNextBatch = "include-unchecked";
    store.state.stopped = false;

    const parsedBody = (body ?? {}) as { leaf?: unknown; agentKey?: Hex };
    let added = 0;

    if (parsedBody.leaf) {
      const leaf = decodeSignedLeaf(parsedBody.leaf);
      store.state.queue.push({
        leaf,
        agentKey: parsedBody.agentKey ?? ("0x" as Hex),
        queuedAt: Date.now(),
      });
      added += 1;
    } else if (store.state.rejectedAtIntake.length > 0) {
      const rejected = store.state.rejectedAtIntake.splice(0);
      for (const r of rejected) {
        store.state.queue.push({
          leaf: r.leaf,
          agentKey: r.agentKey,
          queuedAt: Date.now(),
        });
        added += 1;
      }
    }

    await store.save();
    log.breach(
      `EVIL MODE: next batch will include ${added} unchecked leaf/leaves`,
    );
    return {
      status: 200,
      body: { ok: true, mode: "include-unchecked", queued: added },
    };
  }

  if (path === "/v1/demo/replay") {
    store.state.evilNextBatch = "replay";
    store.state.stopped = false;

    const parsedBody = (body ?? {}) as {
      leaf?: unknown;
      agentKey?: Hex;
      taskRef?: Hex;
    };
    let leaf: SignedLeaf | null = null;
    let agentKey: Hex = "0x";

    if (parsedBody.leaf) {
      leaf = decodeSignedLeaf(parsedBody.leaf);
      agentKey = parsedBody.agentKey ?? "0x";
    } else if (store.state.lastPaidLeaf) {
      leaf = store.state.lastPaidLeaf.leaf;
      agentKey = store.state.lastPaidLeaf.agentKey;
    }

    if (!leaf) {
      return {
        status: 400,
        body: {
          error: {
            code: "VALIDATION_ERROR",
            message: "No paid leaf available to replay",
            hint: "Settle at least one leaf first or pass { leaf, agentKey }.",
          },
        },
      };
    }

    store.state.queue.push({
      leaf,
      agentKey,
      queuedAt: Date.now(),
    });
    await store.save();
    log.breach(
      `EVIL MODE: re-queued leaf seq=${leaf.seq.toString()} for replay (V5)`,
    );
    return {
      status: 200,
      body: { ok: true, mode: "replay", seq: leaf.seq.toString() },
    };
  }

  if (path === "/v1/demo/overspend") {
    store.state.evilNextBatch = "overspend";
    store.state.stopped = false;

    const parsedBody = (body ?? {}) as { leaf?: unknown; agentKey?: Hex };
    let added = 0;

    if (parsedBody.leaf) {
      const leaf = decodeSignedLeaf(parsedBody.leaf);
      store.state.queue.push({
        leaf,
        agentKey: parsedBody.agentKey ?? ("0x" as Hex),
        queuedAt: Date.now(),
      });
      added = 1;
    } else {
      const idx = store.state.rejectedAtIntake.findIndex((r) =>
        r.reason.startsWith("V3"),
      );
      if (idx >= 0) {
        const [item] = store.state.rejectedAtIntake.splice(idx, 1);
        if (item) {
          store.state.queue.push({
            leaf: item.leaf,
            agentKey: item.agentKey,
            queuedAt: Date.now(),
          });
          added = 1;
        }
      }
    }

    await store.save();
    log.breach(`EVIL MODE: next batch will include overspend leaf (${added})`);
    return {
      status: 200,
      body: { ok: true, mode: "overspend", queued: added },
    };
  }

  if (path === "/v1/demo/requeue") {
    store.state.stopped = false;
    const held = store.state.held.splice(0);
    const requeued: Hex[] = [];
    const dropped: Array<{ hash: Hex; reason: string }> = [];

    for (const h of held) {
      const mKey = h.leaf.mandateId.toLowerCase();
      const tip = store.state.tips[mKey] ?? null;
      if (checkV5(tip, h.leaf)) {
        store.state.queue.push({ ...h, queuedAt: Date.now() });
        store.state.tips[mKey] = h.leaf;
        requeued.push(h.leaf.hash);
      } else {
        dropped.push({
          hash: h.leaf.hash,
          reason: `Chain does not link to tip seq=${tip?.seq.toString() ?? "0"}`,
        });
      }
    }

    await store.save();
    log.info(
      `Re-queued ${requeued.length} held honest leaves (dropped ${dropped.length})`,
    );
    return {
      status: 200,
      body: { ok: true, requeued, dropped },
    };
  }

  if (path === "/v1/demo/reset") {
    await store.reset(config.deployBlock);
    log.info("Operator local state reset");
    return { status: 200, body: { ok: true } };
  }

  return {
    status: 404,
    body: {
      error: {
        code: "VALIDATION_ERROR",
        message: `Unknown demo endpoint: ${path}`,
      },
    },
  };
}
