import { createServer, type Server, type ServerResponse } from "node:http";
import type { WatchtowerConfig } from "./config.js";
import type { WatchtowerStore } from "./store.js";

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  corsOrigin: string,
): void {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": corsOrigin,
    "access-control-allow-methods": "GET,OPTIONS",
    "access-control-allow-headers": "content-type",
  });
  res.end(JSON.stringify(body));
}

export function createAlertsServer(opts: {
  config: WatchtowerConfig;
  store: WatchtowerStore;
}): Server {
  const { config, store } = opts;

  return createServer((req, res) => {
    const cors = config.corsOrigin;
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "access-control-allow-origin": cors,
        "access-control-allow-methods": "GET,OPTIONS",
        "access-control-allow-headers": "content-type",
      });
      res.end();
      return;
    }

    const url = new URL(req.url ?? "/", `http://127.0.0.1:${config.port}`);
    const path = url.pathname;

    if (req.method === "GET" && path === "/health") {
      const batches = Object.values(store.state.batches);
      const anyMember = batches.some((b) => b.member);
      sendJson(
        res,
        200,
        {
          ok: true,
          lastBlock: store.state.lastSyncedBlock.toString(10),
          batchesSeen: batches.length,
          member: batches.length === 0 ? true : anyMember,
        },
        cors,
      );
      return;
    }

    if (req.method === "GET" && path === "/v1/alerts") {
      const limitParam = Number(url.searchParams.get("limit") ?? "50");
      const limit =
        Number.isFinite(limitParam) && limitParam > 0
          ? Math.min(200, Math.floor(limitParam))
          : 50;
      sendJson(
        res,
        200,
        { alerts: store.state.alerts.slice(0, limit) },
        cors,
      );
      return;
    }

    if (req.method === "GET" && path === "/v1/events") {
      res.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache",
        connection: "keep-alive",
        "access-control-allow-origin": cors,
      });
      res.write(": connected\n\n");

      const unsub = store.subscribeAlerts((alert) => {
        res.write(`event: alert\ndata: ${JSON.stringify(alert)}\n\n`);
      });

      const heartbeat = setInterval(() => {
        res.write(": heartbeat\n\n");
      }, 15_000);

      req.on("close", () => {
        unsub();
        clearInterval(heartbeat);
      });
      return;
    }

    sendJson(
      res,
      404,
      { error: { code: "VALIDATION_ERROR", message: `Not found: ${path}` } },
      cors,
    );
  });
}
