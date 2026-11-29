import {
  generatePqcKeypair,
  pqcSign,
  pqcVerify,
  fetchPqcStatus,
  fetchEvmWindow,
  fetchKemKey,
  openEvmWindowMsg,
  ensurePqcRegistered,
  getNetwork,
  createClient,
  explorerTxUrl,
  explorerAddressUrl,
  qorToEvm,
  evmToQor,
  type PqcKeypair,
  type PqcStatus,
  type EvmWindow,
  type OpenEvmWindowParams,
} from "@qorechain/sdk";

export type { PqcKeypair, PqcStatus, EvmWindow, OpenEvmWindowParams };

export function qoreGenerateDsaKeypair(seed?: Uint8Array): PqcKeypair {
  return generatePqcKeypair(seed);
}

export function qoreDsaSign(
  secretKey: Uint8Array,
  message: Uint8Array,
  opts?: { hedged?: boolean },
): Uint8Array {
  return pqcSign(secretKey, message, opts);
}

export function qoreDsaVerify(
  publicKey: Uint8Array,
  message: Uint8Array,
  signature: Uint8Array,
): boolean {
  return pqcVerify(publicKey, message, signature);
}

export async function qoreFetchPqcStatus(opts: {
  rest: string;
  address: string;
  fetch?: typeof globalThis.fetch;
}): Promise<PqcStatus> {
  return fetchPqcStatus(opts);
}

export async function qoreFetchEvmWindow(opts: {
  rest: string;
  address: string;
  fetch?: typeof globalThis.fetch;
}): Promise<EvmWindow> {
  return fetchEvmWindow(opts);
}

export async function qoreFetchKemKey(opts: {
  rest: string;
  address: string;
  fetch?: typeof globalThis.fetch;
}) {
  return fetchKemKey(opts);
}

export function qoreBuildOpenEvmWindowMsg(
  params: Parameters<typeof openEvmWindowMsg>[0],
) {
  return openEvmWindowMsg(params);
}

export async function qoreEnsurePqcRegistered(
  txClient: Parameters<typeof ensurePqcRegistered>[0],
  opts: Parameters<typeof ensurePqcRegistered>[1],
) {
  return ensurePqcRegistered(txClient, opts);
}

export function qoreGetNetwork(name: "testnet" | "mainnet" | "localnet") {
  return getNetwork(name);
}

export function qoreCreateClient(opts?: Parameters<typeof createClient>[0]) {
  return createClient(opts);
}

export function qoreToEvmAddress(qorAddress: string): string {
  return qorToEvm(qorAddress);
}

export function qoreToQorAddress(evmAddress: string): string {
  return evmToQor(evmAddress);
}

export function qoreExplorerTxUrl(baseUrl: string, txHash: string): string {
  return explorerTxUrl({ explorerUrl: baseUrl }, txHash) ?? `${baseUrl}/tx/${txHash}`;
}

export function qoreExplorerAddressUrl(baseUrl: string, address: string): string {
  return (
    explorerAddressUrl({ explorerUrl: baseUrl }, address) ??
    `${baseUrl}/address/${address}`
  );
}
