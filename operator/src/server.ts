import { readFile } from "node:fs/promises";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import {
  buildTree,
  KageError,
  serializeJson,
  ZERO_BYTES32,
  type Hex,
  type KeyBundle,
} from "@kage/sdk";
import type { OperatorChain } from "./chain.js";
import type { OperatorConfig } from "./config.js";
import { handleDemoRoute } from "./evil.js";
import { processIntake } from "./intake.js";
import type { Logger } from "./log.js";
import { getReceiptPath } from "./receipts.js";
import type { OperatorStore } from "./store.js";

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  corsOrigin: string,
): void {
  const json = serializeJson(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": corsOrigin,
    "access-control-allow-methods": "GET,POST,OPTIONS",
    "access-control-allow-headers": "content-type,authorization",
  });
  res.end(json);
}

function sendError(
  res: ServerResponse,
  status: number,
  code: string,
  message: string,
  corsOrigin: string,
  hint?: string,
): void {
  sendJson(res, status, { error: { code, message, hint } }, corsOrigin);
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 1024 * 1024) {
      throw new Error("Request body too large");
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return undefined;
  return JSON.parse(text);
}

export function createOperatorServer(opts: {
  config: OperatorConfig;
  store: OperatorStore;
  chain: OperatorChain;
  log: Logger;
  keys?: KeyBundle;
}): Server {
  const { config, store, chain, log, keys } = opts;

  return createServer(async (req, res) => {
    const cors = config.corsOrigin;
    try {
      if (req.method === "OPTIONS") {
        res.writeHead(204, {
          "access-control-allow-origin": cors,
          "access-control-allow-methods": "GET,POST,OPTIONS",
          "access-control-allow-headers": "content-type,authorization",
        });
        res.end();
        return;
      }

      const url = new URL(req.url ?? "/", `http://127.0.0.1:${config.port}`);
      const path = url.pathname;

      // GET /health
      if (req.method === "GET" && path === "/health") {
        let bond = "0";
        try {
          const b = await chain.client.getOperatorBond(chain.operatorAddress);
          bond = b.bond.toString(10);
        } catch {
          // ignore RPC hiccup on health
        }
        sendJson(
          res,
          200,
          {
            ok: !store.state.stopped,
            chainId: config.chainId,
            head: {
              batchNo: store.state.head.batchNo.toString(10),
              headerHash: store.state.head.headerHash,
            },
            queue: store.state.queue.length,
            bond,
          },
          cors,
        );
        return;
      }

      // GET /v1/mandates/:id/next
      const nextMatch = path.match(/^\/v1\/mandates\/(0x[0-9a-fA-F]{64})\/next$/);
      if (req.method === "GET" && nextMatch) {
        const mandateId = nextMatch[1]!.toLowerCase();
        const tip = store.state.tips[mandateId] ?? null;
        sendJson(
          res,
          200,
          {
            mandateId,
            seq: tip ? (tip.seq + 1n).toString(10) : "1",
            prevLeafHash: tip ? tip.hash : ZERO_BYTES32,
            spentAfter: tip ? tip.spentAfter.toString(10) : "0",
          },
          cors,
        );
        return;
      }

      // GET /v1/batches
      if (req.method === "GET" && path === "/v1/batches") {
        const list = Object.values(store.state.batches)
          .sort((a, b) => (a.batchNo > b.batchNo ? -1 : 1))
          .map((b) => ({
            batchNo: b.batchNo.toString(10),
            status: b.status,
            headerHash: b.headerHash,
            leafCount: b.header.leafCount,
            windowEndsAt: b.windowEndsAt.toString(10),
            txHashes: {
              submit: b.submitTxHash,
              finalize: b.finalizeTxHash ?? null,
              withdrawals: b.withdrawalTxs,
            },
          }));
        sendJson(res, 200, { batches: list }, cors);
        return;
      }

      // GET /v1/batches/:no/proofs
      const proofsMatch = path.match(/^\/v1\/batches\/(\d+)\/proofs$/);
      if (req.method === "GET" && proofsMatch) {
        const batch = store.state.batches[proofsMatch[1]!];
        if (!batch) {
          sendError(
            res,
            404,
            "VALIDATION_ERROR",
            `Batch #${proofsMatch[1]} not found`,
            cors,
          );
          return;
        }
        const tree = buildTree(batch.leaves.map((l) => l.hash));
        sendJson(
          res,
          200,
          {
            batchNo: batch.batchNo.toString(10),
            actionRoot: tree.root,
            leaves: batch.leaves.map((l, idx) => ({
              hash: l.hash,
              proof: tree.proof(idx),
            })),
          },
          cors,
        );
        return;
      }

      // GET /v1/receipts/:taskRef
      const receiptMatch = path.match(/^\/v1\/receipts\/(0x[0-9a-fA-F]{64})$/);
      if (req.method === "GET" && receiptMatch) {
        const filePath = getReceiptPath(config.receiptsDir, receiptMatch[1]!);
        if (!filePath) {
          sendError(
            res,
            404,
            "NOT_READY",
            `Receipt for ${receiptMatch[1]} not yet written`,
            cors,
          );
          return;
        }
        const content = await readFile(filePath, "utf8");
        res.writeHead(200, {
          "content-type": "application/json; charset=utf-8",
          "access-control-allow-origin": cors,
        });
        res.end(content);
        return;
      }

      // Write endpoints require Bearer $API_TOKEN
      if (req.method === "POST") {
        const auth = req.headers.authorization ?? "";
        if (auth !== `Bearer ${config.apiToken}`) {
          sendError(
            res,
            401,
            "SIGNATURE_ERROR",
            "Missing or invalid Authorization Bearer token",
            cors,
          );
          return;
        }

        const body = await readJsonBody(req);

        // POST /v1/actions
        if (path === "/v1/actions") {
          const result = await processIntake(body, chain, store, config);
          if (result.ok) {
            sendJson(
              res,
              202,
              {
                queued: true,
                idempotent: result.idempotent ?? false,
                position: result.position,
                expectedBatchNo: result.expectedBatchNo,
              },
              cors,
            );
          } else {
            sendError(
              res,
              result.status,
              result.code,
              result.message,
              cors,
              result.hint,
            );
          }
          return;
        }

        // POST /v1/demo/*
        if (path.startsWith("/v1/demo/")) {
          if (!config.demoMode) {
            sendError(
              res,
              404,
              "VALIDATION_ERROR",
              "Demo endpoints are disabled (set DEMO_MODE=1)",
              cors,
            );
            return;
          }
          const demoRes = await handleDemoRoute(
            path,
            body,
            store,
            config,
            log,
            { chain, keys },
          );
          sendJson(res, demoRes.status, demoRes.body, cors);
          return;
        }
      }

      sendError(
        res,
        404,
        "VALIDATION_ERROR",
        `Route not found: ${req.method} ${path}`,
        cors,
      );
    } catch (err) {
      if (err instanceof KageError) {
        sendError(res, 400, err.code, err.message, cors, err.hint);
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      log.error(`HTTP error: ${message}`);
      sendError(res, 500, "NETWORK_ERROR", message, cors);
    }
  });
}
