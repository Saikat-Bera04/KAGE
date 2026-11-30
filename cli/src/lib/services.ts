import type { KageClient, SettlementEvent } from "@kage/sdk";

export class ServiceError extends Error {
  constructor(
    readonly service: string,
    message: string,
    readonly status?: number,
    readonly body?: unknown,
  ) {
    super(`${service}: ${message}`);
  }
}

async function req<T>(service: string, url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
  } catch (err) {
    throw new ServiceError(service, `unreachable at ${url} (${err instanceof Error ? err.message : err})`);
  }
  const text = await res.text();
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    /* keep text */
  }
  if (!res.ok) {
    const msg = (body as { error?: { code?: string; message?: string } })?.error;
    throw new ServiceError(service, `HTTP ${res.status} ${msg?.code ?? ""} ${msg?.message ?? text.slice(0, 200)}`.trim(), res.status, body);
  }
  return body as T;
}

export interface OperatorHealth {
  ok: boolean;
  chainId: number;
  head: { batchNo: string; headerHash: string };
  queue: number;
  bond: string;
}

export function operatorApi(baseUrl: string, token: string) {
  const post = <T>(path: string, body: unknown = {}) =>
    req<T>("Operator", `${baseUrl}${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  return {
    health: () => req<OperatorHealth>("Operator", `${baseUrl}/health`),
    batches: () =>
      req<{ batches: Array<{ batchNo: string; status: string; headerHash: string; leafCount: number; windowEndsAt: string; txHashes: { submit: string; finalize: string | null; withdrawals: string[] } }> }>(
        "Operator",
        `${baseUrl}/v1/batches`,
      ),
    receipt: (taskRef: string) => req<Record<string, unknown>>("Operator", `${baseUrl}/v1/receipts/${taskRef}`),
    demo: <T = Record<string, unknown>>(name: string, body: unknown = {}) => post<T>(`/v1/demo/${name}`, body),
  };
}

export interface WatchtowerAlert {
  id: string;
  at: number;
  kind: string;
  batchNo: number;
  violation?: string;
  txHash: string;
  text: string;
}

export function watchtowerApi(baseUrl: string) {
  return {
    health: () => req<{ ok: boolean; lastBlock: string; batchesSeen: number }>("Watchtower", `${baseUrl}/health`),
    alerts: (limit = 50) => req<{ alerts: WatchtowerAlert[] }>("Watchtower", `${baseUrl}/v1/alerts?limit=${limit}`),
    /** Subscribes to the SSE stream (`event: alert`). Returns an unsubscribe function. */
    subscribe(onAlert: (a: WatchtowerAlert) => void, onError?: (e: unknown) => void): () => void {
      const ctrl = new AbortController();
      (async () => {
        const res = await fetch(`${baseUrl}/v1/events`, { signal: ctrl.signal });
        if (!res.body) throw new Error("no SSE body");
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let idx: number;
          while ((idx = buf.indexOf("\n\n")) >= 0) {
            const chunk = buf.slice(0, idx);
            buf = buf.slice(idx + 2);
            const data = chunk
              .split("\n")
              .filter((l) => l.startsWith("data:"))
              .map((l) => l.slice(5).trim())
              .join("\n");
            if (data && /^event: alert$/m.test(chunk)) onAlert(JSON.parse(data) as WatchtowerAlert);
          }
        }
      })().catch((err) => {
        if (!ctrl.signal.aborted) onError?.(err);
      });
      return () => ctrl.abort();
    },
  };
}

export interface AgentTask {
  taskRef: string;
  status: "opening" | "planning" | "signing" | "sent" | "failed";
  plan?: { actions: Array<{ recipient: string; recipientLabel: string | null; amount: string; memo: string }>; notes: string };
  results: Array<{ leafHash?: string; operator: "queued" | "rejected"; code?: string; message?: string }>;
  error?: string;
}

export function agentApi(baseUrl: string) {
  const post = <T>(path: string, body: unknown) =>
    req<T>("Agent", `${baseUrl}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  return {
    health: () =>
      req<{ ok: boolean; provider: string; model: string | null; kageCli: string; agentKey: string | null; kemKey: string | null }>(
        "Agent",
        `${baseUrl}/health`,
      ),
    submitTask: (body: unknown) => post<{ taskRef: string }>("/v1/tasks", body),
    task: (taskRef: string) => req<AgentTask>("Agent", `${baseUrl}/v1/tasks/${taskRef}`),
  };
}

/** Collects contract events from a start block; waitFor() helpers poll it. */
export class ChainWatcher {
  readonly events: SettlementEvent[] = [];
  private next: bigint;
  constructor(
    private readonly client: KageClient,
    fromBlock: bigint,
  ) {
    this.next = fromBlock;
  }

  static async fromNow(client: KageClient): Promise<ChainWatcher> {
    const head = await client.publicClient.getBlockNumber({ cacheTime: 0 });
    return new ChainWatcher(client, head + 1n);
  }

  async poll(): Promise<SettlementEvent[]> {
    const head = await this.client.publicClient.getBlockNumber({ cacheTime: 0 });
    if (head < this.next) return [];
    const fresh = await this.client.scanEvents({ fromBlock: this.next, toBlock: head });
    this.next = head + 1n;
    this.events.push(...fresh);
    return fresh;
  }

  async find<N extends SettlementEvent["eventName"]>(
    name: N,
    pred: (e: Extract<SettlementEvent, { eventName: N }>) => boolean = () => true,
  ): Promise<Extract<SettlementEvent, { eventName: N }> | undefined> {
    await this.poll();
    return this.events.find(
      (e): e is Extract<SettlementEvent, { eventName: N }> => e.eventName === name && pred(e as never),
    );
  }

  all<N extends SettlementEvent["eventName"]>(name: N): Array<Extract<SettlementEvent, { eventName: N }>> {
    return this.events.filter((e): e is Extract<SettlementEvent, { eventName: N }> => e.eventName === name);
  }
}
