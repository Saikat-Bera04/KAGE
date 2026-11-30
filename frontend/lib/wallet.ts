"use client";

/**
 * QoreX through the official kit, as in qorechain/build-before-qday
 * workshop-1/02-qday-guestbook: wagmi + RainbowKit + `qorexWallet` (chain definitions
 * from @qorechain/qorex-rainbowkit, per its README).
 *
 * QoreX answers eth_chainId / eth_accounts / eth_requestAccounts /
 * wallet_switchEthereumChain on the EVM lane; signing methods are not supported
 * yet, so the dashboard uses the wallet for the account address only.
 */
import { connectorsForWallets } from "@rainbow-me/rainbowkit";
import { injectedWallet } from "@rainbow-me/rainbowkit/wallets";
import { qorechain, qorechainTestnet, qorexWallet } from "@qorechain/qorex-rainbowkit";
import type { Chain } from "viem";
import { createConfig, http } from "wagmi";

const connectors = connectorsForWallets(
  [
    {
      groupName: "Recommended",
      wallets: [() => qorexWallet({ pollAccountsOnFocus: true }), injectedWallet],
    },
  ],
  {
    appName: "Kage",
    projectId: process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID ?? "unused",
  },
);

export const wagmiConfig = createConfig({
  // The kit's .d.ts inlines an older viem `prepareTransactionRequest` signature; the
  // chain objects themselves are plain data, so this cast is type-only.
  chains: [qorechainTestnet as unknown as Chain, qorechain as unknown as Chain],
  connectors,
  transports: {
    [qorechainTestnet.id]: http(),
    [qorechain.id]: http(),
  },
  ssr: true,
});

/** Lets the (non-React) live client open the connect modal and learn the account. */
export const walletBridge: {
  openConnect: (() => void) | null;
  address: string | null;
  listeners: Set<(address: string | null) => void>;
  setAddress(address: string | null): void;
} = {
  openConnect: null,
  address: null,
  listeners: new Set(),
  setAddress(address) {
    if (address === this.address) return;
    this.address = address;
    this.listeners.forEach((l) => l(address));
  },
};
