"use client";

import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { KageLogo } from "@/components/ui/KageLogo";
import { StatusPill } from "@/components/ui/Pill";
import { StatusDot } from "@/components/ui/StatusDot";
import { shortHash } from "@/lib/format";

export function TopBar({
  chainId,
  mode,
  walletConnected,
  walletAddress,
  onConnect,
  reconnecting = false,
}: {
  reconnecting?: boolean;
  chainId: number;
  mode: "mock" | "live";
  walletConnected: boolean;
  walletAddress: string | null;
  onConnect: () => void;
}) {
  return (
    <header className="topbar">
      <div className="wrap topbar-inner">
        <Link
          className="brand brand--s"
          href="/"
          aria-label="Kage — landing page"
        >
          <KageLogo />
          <span className="brand-word">Kage</span>
        </Link>

        <div className="topbar-right">
          <StatusPill>
            <StatusDot tone="mint" />
            <span>Diana · {chainId}</span>
          </StatusPill>

          {reconnecting && (
            <StatusPill>
              <StatusDot tone="muted" />
              <span>Reconnecting…</span>
            </StatusPill>
          )}

          <StatusPill className="topbar-mode">
            <span>{mode === "mock" ? "Mock mode" : "Live mode"}</span>
          </StatusPill>

          {mode === "live" ? (
            <Button variant="solid" size="s" onClick={onConnect}>
              {walletConnected && walletAddress
                ? shortHash(walletAddress)
                : "Connect QoreX"}
            </Button>
          ) : (
            <Button variant="ghost" size="s">
              Mock wallet
            </Button>
          )}
        </div>
      </div>
    </header>
  );
}
