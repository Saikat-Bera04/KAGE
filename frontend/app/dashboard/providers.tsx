"use client";

import "@rainbow-me/rainbowkit/styles.css";
import { RainbowKitProvider, darkTheme, useConnectModal } from "@rainbow-me/rainbowkit";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { WagmiProvider, useAccount } from "wagmi";
import { walletBridge, wagmiConfig } from "@/lib/wallet";

function WalletBridge() {
  const { address } = useAccount();
  const { openConnectModal } = useConnectModal();
  useEffect(() => {
    walletBridge.openConnect = openConnectModal ?? null;
  }, [openConnectModal]);
  useEffect(() => {
    walletBridge.setAddress(address ?? null);
  }, [address]);
  return null;
}

/** Wallet providers for live mode only; mock mode renders children unchanged. */
export function KageProviders({ live, children }: { live: boolean; children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());
  if (!live) return <>{children}</>;
  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <RainbowKitProvider theme={darkTheme({ accentColor: "#9B8CFF" })}>
          <WalletBridge />
          {children}
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
