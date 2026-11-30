"use client";

import { useEffect, useState } from "react";
import { AlertFeed, BreachBanner } from "@/components/dashboard/AlertFeed";
import { BatchList } from "@/components/dashboard/BatchList";
import { DemoControls } from "@/components/dashboard/DemoControls";
import { MandatePanel } from "@/components/dashboard/MandatePanel";
import { ReceiptPanel } from "@/components/dashboard/ReceiptPanel";
import { TaskBox } from "@/components/dashboard/TaskBox";
import { TopBar } from "@/components/dashboard/TopBar";
import { getKageMode } from "@/lib/kage";
import { useKage } from "@/lib/useKage";
import dynamic from "next/dynamic";

// Wallet providers (wagmi + RainbowKit + QoreX) are browser-only and live-mode only.
const LiveProviders = dynamic(() => import("./providers").then((m) => m.KageProviders), {
  ssr: false,
});

export default function DashboardPage() {
  if (getKageMode() !== "live") return <Dashboard />;
  return (
    <LiveProviders live>
      <Dashboard />
    </LiveProviders>
  );
}

function Dashboard() {
  const {
    state,
    loading,
    now,
    createMandate,
    revokeMandate,
    planTask,
    sendTask,
    verifyReceipt,
    connectWallet,
    runHonestDemo,
    runAttackDemo,
    resetDemo,
  } = useKage();

  const [walletError, setWalletError] = useState<string | null>(null);

  // S3 first-load reveal (runs once) + C4 card spotlight
  useEffect(() => {
    const reduced =
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const panels = document.querySelectorAll<HTMLElement>("[data-reveal]");

    if (!reduced) {
      requestAnimationFrame(() => {
        panels.forEach((el) => el.classList.add("is-in"));
      });
    } else {
      panels.forEach((el) => el.classList.add("is-in", "is-done"));
    }

    const canHover =
      window.matchMedia && window.matchMedia("(hover: hover)").matches;
    if (!canHover) return;

    const cards = document.querySelectorAll<HTMLElement>(".card");
    let rafId = 0;
    let pending: { card: HTMLElement; x: number; y: number } | null = null;

    function flush() {
      rafId = 0;
      if (!pending) return;
      pending.card.style.setProperty("--mx", `${pending.x}px`);
      pending.card.style.setProperty("--my", `${pending.y}px`);
      pending = null;
    }

    function onPointerMove(e: PointerEvent) {
      const card = e.currentTarget as HTMLElement;
      const rect = card.getBoundingClientRect();
      pending = {
        card,
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      };
      if (!rafId) {
        rafId = requestAnimationFrame(flush);
      }
    }

    cards.forEach((card) =>
      card.addEventListener("pointermove", onPointerMove)
    );

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      cards.forEach((card) =>
        card.removeEventListener("pointermove", onPointerMove)
      );
    };
  }, []);

  async function handleConnect() {
    setWalletError(null);
    try {
      await connectWallet();
    } catch (err) {
      setWalletError(
        err instanceof Error ? err.message : "Failed to connect QoreX."
      );
    }
  }

  const mode = state?.mode ?? "mock";
  const chainId = state?.chainId ?? 9800;

  return (
    <div className="dash-page">
      <TopBar
        chainId={chainId}
        mode={mode}
        walletConnected={state?.walletConnected ?? false}
        walletAddress={state?.walletAddress ?? null}
        onConnect={handleConnect}
        reconnecting={state?.reconnecting ?? false}
      />

      <main className="wrap dash-main">
        <div className="dash-head">
          <div>
            <h1>Dashboard</h1>
            <p className="dash-sub">
              Sign a mandate, send a task, watch it settle. Everything here is
              on QoreChain Diana testnet.
            </p>
          </div>

          {mode === "mock" && (
            <DemoControls
              running={state?.demoRunning ?? false}
              onHonest={runHonestDemo}
              onAttack={runAttackDemo}
              onReset={resetDemo}
            />
          )}
        </div>

        {state?.liveNotice && (
          <p className="quiet-note">{state.liveNotice}</p>
        )}

        {state?.serviceErrors?.map((msg) => (
          <div className="inline-error" role="alert" key={msg}>
            <span>{msg}</span>
          </div>
        ))}

        {state?.live?.sealNote && (
          <p className="quiet-note">{state.live.sealNote}</p>
        )}

        {walletError && (
          <div className="inline-error" role="alert">
            <span>{walletError}</span>
          </div>
        )}

        <div className="dash-grid">
          <div className="dash-col">
            <MandatePanel
              mandate={state?.mandate ?? null}
              loading={loading}
              mode={mode}
              now={now}
              onCreate={createMandate}
              onRevoke={revokeMandate}
              live={state?.live}
            />
            <TaskBox
              mandate={state?.mandate ?? null}
              loading={loading}
              lastCiphertextHash={state?.lastCiphertextHash ?? null}
              onPlan={planTask}
              onSend={sendTask}
            />
          </div>

          <div className="dash-col">
            <BreachBanner alerts={state?.alerts ?? []} />
            <BatchList
              batches={state?.batches ?? []}
              loading={loading}
              now={now}
              asset={state?.mandate?.asset ?? "USDC"}
            />
            <AlertFeed
              alerts={state?.alerts ?? []}
              loading={loading}
              now={now}
            />
            <ReceiptPanel
              receipts={state?.receipts ?? []}
              loading={loading}
              onVerify={verifyReceipt}
            />
          </div>
        </div>
      </main>
    </div>
  );
}
