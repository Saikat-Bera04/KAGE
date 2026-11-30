/**
 * JSON-RPC pass-through in front of Anvil so the resilience tests can simulate an RPC
 * outage without root: services talk to :LISTEN, which forwards to TARGET.
 *
 *   POST /__kage/block {"ms":15000}   refuse every RPC call (socket reset) for ms
 *   GET  /__kage/stats                { blocked, forwarded, refused }
 *
 * Usage: tsx scripts/lib/rpc-proxy.ts <listenPort> <targetUrl>
 */
import { createServer, request } from "node:http";

const [listen = "8546", target = "http://127.0.0.1:8545"] = process.argv.slice(2);
const t = new URL(target);
let blockedUntil = 0;
let forwarded = 0;
let refused = 0;

const server = createServer((req, res) => {
  if (req.url?.startsWith("/__kage/")) {
    if (req.url === "/__kage/stats") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ blocked: Date.now() < blockedUntil, blockedForMs: Math.max(0, blockedUntil - Date.now()), forwarded, refused }));
      return;
    }
    if (req.url === "/__kage/block" && req.method === "POST") {
      let body = "";
      req.on("data", (d) => (body += d));
      req.on("end", () => {
        const ms = Number((JSON.parse(body || "{}") as { ms?: number }).ms ?? 15000);
        blockedUntil = Date.now() + ms;
        process.stdout.write(`rpc-proxy: blocking RPC for ${ms} ms\n`);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true, ms }));
      });
      return;
    }
    res.writeHead(404).end();
    return;
  }
  if (Date.now() < blockedUntil) {
    refused++;
    req.socket.destroy();
    return;
  }
  forwarded++;
  const up = request(
    { host: t.hostname, port: t.port, method: req.method, path: req.url, headers: { ...req.headers, host: t.host } },
    (upRes) => {
      res.writeHead(upRes.statusCode ?? 502, upRes.headers);
      upRes.pipe(res);
    },
  );
  up.on("error", () => {
    if (!res.headersSent) res.writeHead(502);
    res.end();
  });
  req.pipe(up);
});

server.keepAliveTimeout = 1000;
server.listen(Number(listen), "127.0.0.1", () => process.stdout.write(`rpc-proxy: :${listen} → ${target}\n`));
for (const sig of ["SIGTERM", "SIGINT"] as const) process.on(sig, () => server.close(() => process.exit(0)));
