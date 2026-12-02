"use client";

/**
 * Live mode: the same dashboard against QoreChain Diana (or the local Anvil stack).
 *
 * - Chain reads go through @kage/sdk (getMandate, getBatch, scanEvents, verifyReceipt).
 * - Batch lists and receipts come from the operator API; alerts from the watchtower's
 *   SSE stream (EventSource, reconnect with backoff).
 * - Tasks are sealed in the browser with ML-KEM-1024 (@kage/sdk sealTask, which uses
 *   @qorechain/qoreseal) before they leave the page; the agent gets only the envelope.
 * - QoreX cannot sign an ML-DSA-87 digest (or send EVM transactions) yet, so mandates are
 *   created with the `kage mandate create … --register` command the panel shows, and are
 *   picked up from the MandateRegistered event. See LIMITS.md.
 */
import {
  checkV2,
  checkV3,
  checkV4,
  ciphertextHash,
  createKageClient,
  fetchKemPublicKey,
  fromHexBytes,
  parseBigIntField,
  sealTask,
  toHexBytes,
  verifyReceipt as sdkVerifyReceipt,
  type Address,
  type Hex,
  type KageClient as SdkClient,
  type KemPublicKey,
  type Receipt as SdkReceipt,
  type SignedLeaf,
} from "@kage/sdk";
import type { KageClient } from "./kage";
import type {
  ActionLeaf,
  Alert,
  Batch,
  CreateMandateInput,
  KageState,
  Mandate,
  PlannedAction,
  Receipt,
  ReceiptCheck,
  Recipient,
  Violation,
} from "./types";
import { RECEIPT_CHECK_LABELS } from "./types";
import { walletBridge } from "./wallet";

const DECIMALS = 6;
const ZERO = "0x0000000000000000000000000000000000000000";

export class NotReadyError extends Error {
  constructor(message = "Live mode: not available yet") {
    super(message);
    this.name = "NotReadyError";
  }
}

interface TaskRecord {
  taskRef: string;
  mandateId: string;
  at: number;
  status?: string;
  plan?: { actions: Array<{ recipient: string; recipientLabel: string | null; amount: string }> };
  results?: Array<{
    leafHash?: string;
    operator: "queued" | "rejected";
    code?: string;
    seq?: string;
    recipient?: string;
    amount?: string;
    spentAfter?: string;
  }>;
}

const toUnits = (base: bigint) => Number(base) / 10 ** DECIMALS;
const fromUnits = (n: string | number) => {
  const [w, f = ""] = String(n).split(".");
  return BigInt(w + f.padEnd(DECIMALS, "0").slice(0, DECIMALS));
};

function store<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable: per-viewer convenience only */
  }
}

let instance: KageClient | null = null;

export function createLiveKageClient(): KageClient {
  if (instance) return instance;

  const env = {
    chainId: Number(process.env.NEXT_PUBLIC_CHAIN_ID || 9800),
    rpcUrl: process.env.NEXT_PUBLIC_EVM_RPC || "",
    settlement: (process.env.NEXT_PUBLIC_SETTLEMENT_ADDRESS || ZERO) as Address,
    asset: (process.env.NEXT_PUBLIC_MOCK_USDC_ADDRESS || ZERO) as Address,
    deployBlock: BigInt(process.env.NEXT_PUBLIC_DEPLOY_BLOCK || "0"),
    operatorUrl: (process.env.NEXT_PUBLIC_OPERATOR_URL || "http://localhost:8787").replace(/\/$/, ""),
    watchtowerUrl: (process.env.NEXT_PUBLIC_WATCHTOWER_URL || "http://localhost:8788").replace(/\/$/, ""),
    agentUrl: (process.env.NEXT_PUBLIC_AGENT_URL || "http://localhost:8789").replace(/\/$/, ""),
    agentAddress: process.env.NEXT_PUBLIC_AGENT_ADDRESS || "",
  };
  const configured = Boolean(env.rpcUrl) && env.settlement !== ZERO;

  const chain: SdkClient | null = configured
    ? createKageClient({
        rpcUrl: env.rpcUrl,
        chainId: env.chainId,
        settlementAddress: env.settlement,
        deployBlock: env.deployBlock,
        logChunkSize: 5_000n,
      })
    : null;

  let state: KageState = {
    mode: "live",
    chainId: env.chainId,
    walletConnected: false,
    walletAddress: null,
    mandate: null,
    batches: [],
    alerts: [],
    receipts: [],
    lastCiphertextHash: null,
    demoRunning: false,
    liveNotice: configured
      ? null
      : "Live mode: NEXT_PUBLIC_EVM_RPC or NEXT_PUBLIC_SETTLEMENT_ADDRESS is not configured.",
    serviceErrors: [],
    reconnecting: false,
    live: {
      rpcUrl: env.rpcUrl,
      chainId: env.chainId,
      settlement: env.settlement,
      asset: env.asset,
      agentUrl: env.agentUrl,
      agentKey: null,
      canSignMandate: false,
      sealNote: null,
    },
  };

  const listeners = new Set<(s: KageState) => void>();
  const emit = () => listeners.forEach((cb) => cb({ ...state }));
  const set = (patch: Partial<KageState>) => {
    state = { ...state, ...patch };
    emit();
  };

  // ---- per-viewer memory (localStorage; never required for correctness) ----
  const labels: Record<string, string> = {};
  let tasks: TaskRecord[] = [];
  let selectedMandate: string | null = null;
  /** Set when the panel's command is copied: pick the next MandateRegistered after it. */
  let pendingMandate: { seenCount: number; resolve: (m: Mandate) => void } | null = null;
  let started = false;

  // ---- chain event cursor ----
  let nextBlock = env.deployBlock;
  const registered: Array<{ id: Hex; user: string; block: bigint }> = [];
  const rejections = new Map<string, { code: number; leafHash: string }>();
  const receiptCache = new Map<string, Receipt>();
  /** Header hashes of batches the operator has fully paid out (receipt is written then). */
  const paidOut = new Set<string>();
  const errors = new Map<string, string>();
  const retryIn = new Map<string, number>();

  function setError(service: string, message: string | null) {
    if (message) errors.set(service, message);
    else errors.delete(service);
    state = { ...state, serviceErrors: [...errors.values()] };
  }

  async function guarded<T>(service: string, fn: () => Promise<T>, retryS = 4): Promise<T | null> {
    try {
      const out = await fn();
      setError(service, null);
      return out;
    } catch {
      setError(service, `${service} unreachable. Retrying in ${retryS} s`);
      return null;
    }
  }

  async function json<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await fetch(url, init);
    const text = await res.text();
    const body = text ? JSON.parse(text) : undefined;
    if (!res.ok) {
      const err = (body as { error?: { code?: string; message?: string } })?.error;
      throw new Error(err?.message ? `${err.code ?? res.status}: ${err.message}` : `HTTP ${res.status}`);
    }
    return body as T;
  }

  // ---- watchtower SSE with backoff ----
  let es: EventSource | null = null;
  let backoff = 1;
  function mapAlert(a: Alert): Alert {
    return { ...a, at: a.at, batchNo: Number(a.batchNo) };
  }
  function addAlert(a: Alert) {
    if (state.alerts.some((x) => x.id === a.id)) return;
    set({ alerts: [mapAlert(a), ...state.alerts].slice(0, 100) });
  }
  async function loadAlerts() {
    const res = await guarded("Watchtower", () =>
      json<{ alerts: Alert[] }>(`${env.watchtowerUrl}/v1/alerts?limit=50`),
    );
    if (res) {
      const known = new Set(state.alerts.map((a) => a.id));
      const merged = [...state.alerts, ...res.alerts.filter((a) => !known.has(a.id)).map(mapAlert)];
      merged.sort((a, b) => b.at - a.at);
      state = { ...state, alerts: merged.slice(0, 100) };
    }
  }
  function connectSse() {
    if (typeof EventSource === "undefined") return;
    es?.close();
    es = new EventSource(`${env.watchtowerUrl}/v1/events`);
    es.addEventListener("open", () => {
      backoff = 1;
      setError("Watchtower", null);
      set({ reconnecting: false });
      void loadAlerts().then(emit);
    });
    es.addEventListener("alert", (ev) => {
      try {
        addAlert(JSON.parse((ev as MessageEvent).data) as Alert);
      } catch {
        /* ignore malformed */
      }
    });
    es.addEventListener("error", () => {
      es?.close();
      es = null;
      const wait = Math.min(30, backoff);
      backoff = Math.min(30, backoff * 2);
      setError("Watchtower", `Watchtower unreachable. Retrying in ${wait} s`);
      set({ reconnecting: true });
      setTimeout(connectSse, wait * 1000);
    });
  }

  function start() {
    if (started || typeof window === "undefined") return;
    started = true;
    // Optional seed for mandates created outside this browser (e.g. by the demo CLI):
    // NEXT_PUBLIC_RECIPIENT_LABELS="0xa11…=Supplier A,0xb0b…=Supplier B"
    for (const pair of (process.env.NEXT_PUBLIC_RECIPIENT_LABELS || "").split(",")) {
      const [addr, label] = pair.split("=").map((x) => x.trim());
      if (addr && label) labels[addr.toLowerCase()] = label;
    }
    Object.assign(labels, store<Record<string, string>>("kage.labels", {}));
    tasks = store<TaskRecord[]>("kage.tasks", []).filter((t) => t.mandateId);
    selectedMandate = store<string | null>("kage.mandateId", null);
    walletBridge.listeners.add((address) => {
      set({ walletConnected: Boolean(address), walletAddress: address });
    });
    if (walletBridge.address) {
      state = { ...state, walletConnected: true, walletAddress: walletBridge.address };
    }
    if (configured) {
      connectSse();
      void refresh();
    }
  }

  // ---- reads ----
  async function scanChain() {
    if (!chain) return;
    const head = await chain.publicClient.getBlockNumber({ cacheTime: 0 });
    if (head < nextBlock) return;
    const events = await chain.scanEvents({ fromBlock: nextBlock, toBlock: head });
    nextBlock = head + 1n;
    for (const ev of events) {
      if (ev.eventName === "MandateRegistered") {
        registered.push({ id: ev.mandateId, user: ev.user.toLowerCase(), block: ev.blockNumber });
      } else if (ev.eventName === "BatchRejected") {
        rejections.set(`${ev.batchNo}:${ev.txHash}`, { code: ev.violationCode, leafHash: ev.leafHash });
      }
    }
  }

  function chooseMandate(): Hex | null {
    if (pendingMandate && registered.length > pendingMandate.seenCount) {
      selectedMandate = registered[registered.length - 1]!.id;
      save("kage.mandateId", selectedMandate);
    }
    if (selectedMandate && registered.some((r) => r.id.toLowerCase() === selectedMandate!.toLowerCase())) {
      return selectedMandate as Hex;
    }
    const me = state.walletAddress?.toLowerCase();
    const mine = me ? registered.filter((r) => r.user === me) : [];
    const pick = (mine.length ? mine : registered)[ (mine.length ? mine : registered).length - 1 ];
    return pick?.id ?? null;
  }

  async function readMandate(id: Hex): Promise<Mandate | null> {
    if (!chain) return null;
    const m = await chain.getMandate(id);
    if (m.user === ZERO) return null;
    let spent = m.paid;
    const next = await guarded("Operator", () =>
      json<{ spentAfter: string }>(`${env.operatorUrl}/v1/mandates/${id}/next`),
    );
    if (next) spent = BigInt(next.spentAfter);
    const recipients: Recipient[] = m.recipients.map((address, i) => ({
      address,
      label: labels[address.toLowerCase()] ?? `Recipient ${String.fromCharCode(65 + i)}`,
    }));
    return {
      id,
      userKey: m.userKeyHash,
      agentKey: m.agentKeyHash,
      asset: "USDC",
      recipients,
      perTxCap: toUnits(m.perTxCap),
      totalCap: toUnits(m.totalCap),
      validFrom: Number(m.validFrom) * 1000,
      expiresAt: Number(m.expiresAt) * 1000,
      revokedAt: m.revokedAt > 0n ? Number(m.revokedAt) * 1000 : undefined,
      deposit: toUnits(m.deposited),
      spent: toUnits(spent),
    };
  }

  async function refreshTasks() {
    let changed = false;
    for (const t of tasks) {
      if (t.status === "sent" || t.status === "failed") continue;
      const res = await guarded("Agent", () => json<TaskRecord>(`${env.agentUrl}/v1/tasks/${t.taskRef}`));
      if (res) {
        Object.assign(t, { status: res.status, plan: res.plan, results: res.results });
        changed = true;
      }
    }
    if (changed) save("kage.tasks", tasks);
  }

  function leavesByHash(): Map<string, ActionLeaf> {
    const out = new Map<string, ActionLeaf>();
    for (const t of tasks) {
      (t.results ?? []).forEach((r, i) => {
        if (!r.leafHash) return;
        const recipient = r.recipient ?? t.plan?.actions[i]?.recipient ?? "";
        out.set(r.leafHash.toLowerCase(), {
          mandateId: t.mandateId,
          seq: Number(r.seq ?? 0),
          recipient,
          recipientLabel: labels[recipient.toLowerCase()] ?? t.plan?.actions[i]?.recipientLabel ?? undefined,
          amount: r.amount ? toUnits(BigInt(r.amount)) : Number(t.plan?.actions[i]?.amount ?? 0),
          spentAfter: r.spentAfter ? toUnits(BigInt(r.spentAfter)) : 0,
          prevLeafHash: "",
          taskRef: t.taskRef,
          agentSig: "",
          hash: r.leafHash,
          violation: r.operator === "rejected" ? ((r.code as Violation) ?? null) : null,
        });
      });
    }
    return out;
  }

  async function readBatches(): Promise<Batch[] | null> {
    const res = await guarded("Operator", () =>
      json<{
        batches: Array<{
          batchNo: string;
          status: "pending" | "final" | "rejected";
          headerHash: string;
          leafCount: number;
          windowEndsAt: string;
          txHashes: { submit: string; withdrawals: string[] };
        }>;
      }>(`${env.operatorUrl}/v1/batches`),
    );
    if (!res) return null;
    paidOut.clear();
    for (const b of res.batches) {
      if (b.status === "final" && b.txHashes.withdrawals.length >= b.leafCount) paidOut.add(b.headerHash.toLowerCase());
    }
    const own = leavesByHash();
    const out: Batch[] = [];
    for (const b of res.batches.slice(0, 20)) {
      const no = Number(b.batchNo);
      let status = b.status;
      let windowEndsAt = Number(b.windowEndsAt) * 1000;
      let actionRoot = "";
      let ciphertextHash = "";
      let submittedAt = 0;
      if (chain && status === "pending") {
        const onChain = await chain.getBatch(BigInt(b.batchNo)).catch(() => null);
        if (onChain && onChain.headerHash.toLowerCase() === b.headerHash.toLowerCase()) {
          status = onChain.status === "none" ? status : onChain.status;
          windowEndsAt = Number(onChain.windowEndsAt) * 1000;
          actionRoot = onChain.actionRoot;
          ciphertextHash = onChain.ciphertextHash;
          submittedAt = Number(onChain.submittedAt) * 1000;
        }
      }
      // Leaf contents are known only for tasks this browser sealed (the operator
      // API does not publish them); their hashes come from the operator's proofs.
      let leaves: ActionLeaf[] = [];
      // A batch number is reused after a rejection; /proofs serves the current one,
      // so only attach it to the record whose header is the one on chain.
      const reused = res.batches.filter((x) => x.batchNo === b.batchNo).length > 1;
      let isCurrent = !reused;
      if (reused && chain) {
        const onChain = await chain.getBatch(BigInt(b.batchNo)).catch(() => null);
        isCurrent = onChain?.headerHash.toLowerCase() === b.headerHash.toLowerCase();
      }
      const proofs = isCurrent
        ? await json<{ leaves: Array<{ hash: string }> }>(
            `${env.operatorUrl}/v1/batches/${b.batchNo}/proofs`,
          ).catch(() => null)
        : null;
      if (proofs) {
        leaves = proofs.leaves.map((l) => own.get(l.hash.toLowerCase())).filter((l): l is ActionLeaf => Boolean(l));
      }
      let violation: Violation | undefined;
      let violatingLeafSeq: number | undefined;
      if (status === "rejected") {
        const rej = [...rejections.entries()].reverse().find(([k]) => k.startsWith(`${no}:`))?.[1];
        if (rej) {
          violation = `V${rej.code}` as Violation;
          violatingLeafSeq = own.get(rej.leafHash.toLowerCase())?.seq;
        } else {
          violation = state.alerts.find((a) => a.kind === "breach-proven" && a.batchNo === no)?.violation;
        }
      }
      out.push({
        no,
        headerHash: b.headerHash,
        actionRoot,
        leafCount: b.leafCount,
        ciphertextHash,
        submittedAt,
        windowEndsAt,
        status,
        txHash: b.txHashes.submit,
        leaves,
        violation,
        violatingLeafSeq,
      });
    }
    return out;
  }

  function toFrontendReceipt(r: SdkReceipt): Receipt {
    return {
      taskRef: r.taskRef,
      mandateId: r.mandateId,
      batchNo: Number(r.batchNo),
      leafHashes: r.leafHashes,
      txHashes: [
        r.txHashes.mandate,
        r.txHashes.batch,
        ...(r.txHashes.finalize ? [r.txHashes.finalize] : []),
        ...r.txHashes.withdrawals,
      ].filter(Boolean),
      checks: r.checks.map((c) => ({ id: c.id, label: c.label, ok: c.ok })) as ReceiptCheck[],
    };
  }

  async function fetchReceipt(taskRef: string): Promise<SdkReceipt | null> {
    try {
      const raw = await json<SdkReceipt & { batchNo: string }>(`${env.operatorUrl}/v1/receipts/${taskRef}`);
      return { ...raw, batchNo: parseBigIntField(raw.batchNo) };
    } catch {
      return null;
    }
  }

  async function readReceipts(batches: Batch[]): Promise<Receipt[]> {
    // The operator writes a receipt after its batch is final and paid out: only ask then.
    const finalLeaves = new Set(
      batches.filter((b) => b.status === "final" && paidOut.has(b.headerHash.toLowerCase())).flatMap((b) => b.leaves.map((l) => l.hash.toLowerCase())),
    );
    for (const t of tasks) {
      if (receiptCache.has(t.taskRef) || t.status !== "sent") continue;
      if (!(t.results ?? []).some((r) => r.leafHash && finalLeaves.has(r.leafHash.toLowerCase()))) continue;
      const r = await fetchReceipt(t.taskRef);
      if (r) receiptCache.set(t.taskRef, toFrontendReceipt(r));
    }
    return [...receiptCache.values()].reverse();
  }

  let refreshing: Promise<void> | null = null;
  async function refresh(): Promise<void> {
    if (!configured) return;
    if (refreshing) return refreshing;
    refreshing = (async () => {
      const health = await guarded("Agent", () => json<{ agentKey: string | null }>(`${env.agentUrl}/health`));
      if (health && state.live) state = { ...state, live: { ...state.live, agentKey: health.agentKey } };
      await guarded("RPC", scanChain);
      await refreshTasks();
      const id = chooseMandate();
      const mandate = id ? await guarded("RPC", () => readMandate(id)) : null;
      const batches = await readBatches();
      const receipts = await readReceipts(batches ?? state.batches);
      if (pendingMandate && mandate && mandate.id === selectedMandate) {
        pendingMandate.resolve(mandate);
        pendingMandate = null;
      }
      state = {
        ...state,
        mandate: mandate ?? (id ? state.mandate : null),
        batches: batches ?? state.batches,
        receipts,
        serviceErrors: [...errors.values()],
      };
      emit();
    })().finally(() => {
      refreshing = null;
    });
    return refreshing;
  }

  // ---- sealing (in the browser) ----
  let agentKem: { key: KemPublicKey; note: string | null } | null = null;
  async function resolveAgentKem(): Promise<{ key: KemPublicKey; note: string | null }> {
    if (agentKem) return agentKem;
    if (env.agentAddress) {
      try {
        const key = await fetchKemPublicKey(env.agentAddress, {
          restUrl: `${window.location.origin}/lcd`,
        });
        if (key) return (agentKem = { key, note: null });
      } catch {
        /* fall through to the agent's advertised key */
      }
    }
    const health = await json<{ kemKey: string | null }>(`${env.agentUrl}/health`);
    if (!health.kemKey) throw new Error("Agent: no ML-KEM-1024 key available");
    return (agentKem = {
      key: { alg: "ML-KEM-1024", bytes: fromHexBytes(health.kemKey as Hex) },
      note: "Sealed in your browser to the agent's advertised ML-KEM key (not found in the QoreChain registry).",
    });
  }

  async function seal(text: string): Promise<{ envelope: Hex; taskRef: Hex }> {
    const { key, note } = await resolveAgentKem();
    const env_ = await sealTask(text, key);
    if (state.live) state = { ...state, live: { ...state.live, sealNote: note } };
    return { envelope: toHexBytes(env_.bytes), taskRef: ciphertextHash(env_) };
  }

  function recipientsPayload(m: Mandate) {
    return m.recipients.map((r) => ({ label: r.label, address: r.address }));
  }

  const client: KageClient = {
    async getState() {
      start();
      void refresh();
      return state;
    },

    async connectWallet() {
      start();
      if (!walletBridge.openConnect) {
        throw new NotReadyError("QoreX wallet kit is still loading. Try again in a moment.");
      }
      walletBridge.openConnect();
    },

    async createMandate(input: CreateMandateInput): Promise<Mandate> {
      // QoreX cannot produce the ML-DSA-87 mandate signature, so the panel shows the
      // `kage mandate create … --register` command. Remember the labels and resolve
      // once the MandateRegistered event it emits is seen.
      for (const r of input.recipients) labels[r.address.toLowerCase()] = r.label;
      save("kage.labels", labels);
      return new Promise<Mandate>((resolve, reject) => {
        pendingMandate = { seenCount: registered.length, resolve };
        setTimeout(() => {
          if (pendingMandate?.resolve === resolve) {
            pendingMandate = null;
            reject(new Error("RPC: no MandateRegistered seen in 15 minutes. Did the command succeed?"));
          }
        }, 15 * 60 * 1000);
        void refresh();
      });
    },

    async revokeMandate(id: string) {
      throw new NotReadyError(
        `Revoke from your terminal (QoreX cannot sign ML-DSA-87 yet): kage mandate revoke ${id} --submit --address ${env.settlement}`,
      );
    },

    async planTask(text: string): Promise<PlannedAction[]> {
      const m = state.mandate;
      if (!m) throw new Error("No mandate active.");
      const { envelope } = await seal(text);
      const res = await json<{ plan: { actions: Array<{ recipient: string; recipientLabel: string | null; amount: string }> } }>(
        `${env.agentUrl}/v1/plan`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ mandateId: m.id, envelope, recipients: recipientsPayload(m) }),
        },
      ).catch((err: Error) => {
        throw new Error(`Agent: ${err.message}`);
      });
      if (res.plan.actions.length === 0) {
        throw new Error(
          `Agent: no payments recognised. Name the mandate's recipients by label (${m.recipients.map((r) => r.label).join(", ")}).`,
        );
      }
      // Preview only, using the SDK's own V2–V4 checks; the protocol enforces them.
      const sdkMandate = {
        recipients: m.recipients.map((r) => r.address as Address),
        perTxCap: fromUnits(m.perTxCap),
        totalCap: fromUnits(m.totalCap),
      } as Parameters<typeof checkV2>[1];
      let running = fromUnits(m.spent);
      return res.plan.actions.map((a) => {
        const amount = fromUnits(a.amount);
        running += amount;
        const leaf = { recipient: a.recipient as Address, amount, spentAfter: running } as SignedLeaf;
        const violation: Violation | null = !checkV2(leaf, sdkMandate)
          ? "V2"
          : !checkV3(leaf, sdkMandate)
            ? "V3"
            : !checkV4(leaf, sdkMandate)
              ? "V4"
              : null;
        return {
          recipientLabel: a.recipientLabel ?? labels[a.recipient.toLowerCase()] ?? a.recipient,
          recipientAddress: a.recipient,
          amount: Number(a.amount),
          violation,
          checkLabel: violation ? `Breaks ${violation}` : "Within mandate",
        };
      });
    },

    async sendTask(text: string) {
      const m = state.mandate;
      if (!m) throw new Error("No mandate active.");
      const { envelope, taskRef } = await seal(text);
      await json(`${env.agentUrl}/v1/tasks`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mandateId: m.id, envelope, recipients: recipientsPayload(m) }),
      }).catch((err: Error) => {
        throw new Error(`Agent: ${err.message}`);
      });
      tasks = [...tasks.filter((t) => t.taskRef !== taskRef), { taskRef, mandateId: m.id, at: Date.now() }];
      save("kage.tasks", tasks);
      set({ lastCiphertextHash: taskRef });
      void refresh();
    },

    async verifyReceipt(taskRef: string): Promise<Receipt> {
      if (!chain) throw new NotReadyError();
      const raw = await fetchReceipt(taskRef);
      if (!raw) throw new Error("Operator: receipt not written yet");
      const checks: ReceiptCheck[] = RECEIPT_CHECK_LABELS.map((label, i) => ({
        id: (i + 1) as ReceiptCheck["id"],
        label,
        ok: null,
      }));
      const update = () => {
        const r = { ...toFrontendReceipt(raw), checks: [...checks] };
        receiptCache.set(taskRef, r);
        set({ receipts: [...receiptCache.values()].reverse() });
        return r;
      };
      update();
      const verified = await sdkVerifyReceipt(raw, chain, {
        nowSeconds: await chain.getChainTime(),
        onCheck(c) {
          checks[c.id - 1] = { id: c.id, label: c.label, ok: c.ok };
          update();
        },
      });
      verified.checks.forEach((c) => (checks[c.id - 1] = { id: c.id, label: c.label, ok: c.ok }));
      return update();
    },

    subscribe(cb) {
      start();
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
  };

  instance = client;
  return client;
}
