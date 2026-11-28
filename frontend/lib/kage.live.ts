import type { KageClient } from "./kage";
import type {
  CreateMandateInput,
  KageState,
  Mandate,
  PlannedAction,
  Receipt,
} from "./types";

export class NotReadyError extends Error {
  constructor(message = "Live mode: not available yet") {
    super(message);
    this.name = "NotReadyError";
  }
}

export function createLiveKageClient(): KageClient {
  const chainId = Number(process.env.NEXT_PUBLIC_CHAIN_ID || 9800);
  const rpcUrl = process.env.NEXT_PUBLIC_EVM_RPC || "";
  const settlementAddress = process.env.NEXT_PUBLIC_SETTLEMENT_ADDRESS || "";
  const isConfigured =
    Boolean(rpcUrl) &&
    Boolean(settlementAddress) &&
    settlementAddress !== "0x0000000000000000000000000000000000000000";

  let state: KageState = {
    mode: "live",
    chainId,
    walletConnected: false,
    walletAddress: null,
    mandate: null,
    batches: [],
    alerts: [],
    receipts: [],
    lastCiphertextHash: null,
    demoRunning: false,
    liveNotice: isConfigured
      ? null
      : "Live mode: not available yet — Diana RPC or settlement address is not configured.",
  };

  const listeners = new Set<(s: KageState) => void>();

  function emit() {
    listeners.forEach((cb) => cb({ ...state }));
  }

  return {
    async getState() {
      return state;
    },

    async connectWallet() {
      const eth =
        typeof window !== "undefined"
          ? (
              window as Window & {
                qorex?: { request: (args: { method: string }) => Promise<string[]> };
                ethereum?: { request: (args: { method: string }) => Promise<string[]> };
              }
            ).qorex ||
            (
              window as Window & {
                ethereum?: { request: (args: { method: string }) => Promise<string[]> };
              }
            ).ethereum
          : undefined;

      if (!eth) {
        throw new NotReadyError("Live mode: QoreX wallet extension not detected.");
      }
      const accounts = await eth.request({ method: "eth_requestAccounts" });
      state = {
        ...state,
        walletConnected: accounts.length > 0,
        walletAddress: accounts[0] ?? null,
      };
      emit();
    },

    async createMandate(_input: CreateMandateInput): Promise<Mandate> {
      throw new NotReadyError("Live mode: not available yet");
    },

    async revokeMandate(_id: string): Promise<void> {
      throw new NotReadyError("Live mode: not available yet");
    },

    async planTask(_text: string): Promise<PlannedAction[]> {
      throw new NotReadyError("Live mode: not available yet");
    },

    async sendTask(_text: string): Promise<void> {
      throw new NotReadyError("Live mode: not available yet");
    },

    async verifyReceipt(_taskRef: string): Promise<Receipt> {
      throw new NotReadyError("Live mode: not available yet");
    },

    subscribe(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
  };
}
