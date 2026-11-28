"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import type { Receipt } from "@/lib/types";
import { HashCopy } from "./MandatePanel";

export function ReceiptPanel({
  receipts,
  loading,
  onVerify,
}: {
  receipts: Receipt[];
  loading: boolean;
  onVerify: (taskRef: string) => Promise<Receipt>;
}) {
  const [revealedCount, setRevealedCount] = useState<Record<string, number>>(
    {}
  );
  const [verifyingRef, setVerifyingRef] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);

  useEffect(() => {
    return () => {
      timersRef.current.forEach((t) => clearTimeout(t));
    };
  }, []);

  async function handleVerify(taskRef: string) {
    setError(null);
    setVerifyingRef(taskRef);
    try {
      const updated = await onVerify(taskRef);
      const reduced =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      if (reduced) {
        setRevealedCount((prev) => ({
          ...prev,
          [taskRef]: updated.checks.length,
        }));
      } else {
        setRevealedCount((prev) => ({ ...prev, [taskRef]: 0 }));
        updated.checks.forEach((_, idx) => {
          const t = setTimeout(() => {
            setRevealedCount((prev) => ({ ...prev, [taskRef]: idx + 1 }));
          }, (idx + 1) * 120);
          timersRef.current.push(t);
        });
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to verify receipt."
      );
    } finally {
      setVerifyingRef(null);
    }
  }

  function handleDownload(receipt: Receipt) {
    const blob = new Blob([JSON.stringify(receipt, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kage-receipt-batch-${receipt.batchNo}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <Card className="panel" revealIndex={4}>
      <div className="panel-head">
        <h2>Receipts</h2>
        <p>Re-check any task against the chain.</p>
      </div>

      <div className="panel-body">
        {loading ? (
          <div className="skeleton-stack" aria-busy="true">
            <div className="skeleton-bar" />
            <div className="skeleton-bar skeleton-bar--short" />
          </div>
        ) : receipts.length === 0 ? (
          <p className="empty-note">
            No settled receipts yet. Receipts appear once a batch finalizes.
          </p>
        ) : (
          <div className="receipt-list">
            {receipts.map((receipt) => {
              const verifiedAllOnServer = receipt.checks.every(
                (c) => c.ok === true
              );
              const count =
                revealedCount[receipt.taskRef] ??
                (verifiedAllOnServer ? receipt.checks.length : 0);
              const showChecks =
                count > 0 || verifiedAllOnServer || verifyingRef === receipt.taskRef;
              const passedCount = receipt.checks
                .slice(0, count)
                .filter((c) => c.ok === true).length;

              return (
                <div className="receipt-card" key={receipt.taskRef}>
                  <div className="receipt-head">
                    <div className="receipt-meta">
                      <HashCopy value={receipt.taskRef} />
                      <span>Batch #{receipt.batchNo}</span>
                      <span>
                        {verifiedAllOnServer && count === 7
                          ? "7/7 verified"
                          : "Ready to verify"}
                      </span>
                    </div>

                    <div className="receipt-actions">
                      <Button
                        variant="ghost"
                        size="s"
                        small
                        disabled={verifyingRef === receipt.taskRef}
                        onClick={() => handleVerify(receipt.taskRef)}
                      >
                        Verify receipt
                      </Button>
                      <Button
                        variant="ghost"
                        size="s"
                        small
                        onClick={() => handleDownload(receipt)}
                      >
                        Download receipt.json
                      </Button>
                    </div>
                  </div>

                  {showChecks && (
                    <>
                      <ul className="checks-list">
                        {receipt.checks.map((check, idx) => {
                          const revealed = idx < count;
                          return (
                            <li className="check-row" key={check.id}>
                              <span>{check.label}</span>
                              {!revealed || check.ok === null ? (
                                <span
                                  className="check-pending"
                                  aria-label="Pending"
                                >
                                  —
                                </span>
                              ) : check.ok ? (
                                <span
                                  className="check-ok"
                                  aria-label="Passed"
                                >
                                  ✓
                                </span>
                              ) : (
                                <span
                                  className="check-bad"
                                  aria-label="Failed"
                                >
                                  ✕
                                </span>
                              )}
                            </li>
                          );
                        })}
                      </ul>

                      {passedCount === 7 && (
                        <div className="verified-total">7/7 verified</div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {error && (
          <div className="inline-error" role="alert">
            <span>{error}</span>
          </div>
        )}
      </div>
    </Card>
  );
}
