import type {
  CreateMandateInput,
  KageState,
  Mandate,
  PlannedAction,
  Receipt,
} from "./types";
import { createMockKageClient } from "./kage.mock";
import { createLiveKageClient } from "./kage.live";

export interface KageClient {
  getState(): Promise<KageState>;
  createMandate(input: CreateMandateInput): Promise<Mandate>;
  revokeMandate(id: string): Promise<void>;
  planTask(text: string): Promise<PlannedAction[]>;
  sendTask(text: string): Promise<void>;
  verifyReceipt(taskRef: string): Promise<Receipt>;
  connectWallet?(): Promise<void>;
  runHonestDemo?(): Promise<void>;
  runAttackDemo?(): Promise<void>;
  resetDemo?(): Promise<void>;
  subscribe(cb: (state: KageState) => void): () => void;
}

export function getKageMode(): "mock" | "live" {
  const raw = process.env.NEXT_PUBLIC_KAGE_MODE;
  return raw === "live" ? "live" : "mock";
}

export function createKageClient(): KageClient {
  if (getKageMode() === "live") {
    return createLiveKageClient();
  }
  return createMockKageClient();
}
