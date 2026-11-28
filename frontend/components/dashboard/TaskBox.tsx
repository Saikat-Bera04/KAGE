"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { formatAmount, shortHash } from "@/lib/format";
import type { Mandate, PlannedAction } from "@/lib/types";

export function TaskBox({
  mandate,
  loading,
  lastCiphertextHash,
  onPlan,
  onSend,
}: {
  mandate: Mandate | null;
  loading: boolean;
  lastCiphertextHash: string | null;
  onPlan: (text: string) => Promise<PlannedAction[]>;
  onSend: (text: string) => Promise<void>;
}) {
  const [text, setText] = useState(
    "Pay Supplier A 180 and Supplier B 220 for November."
  );
  const [planned, setPlanned] = useState<PlannedAction[] | null>(null);
  const [planning, setPlanning] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedCipher, setCopiedCipher] = useState(false);

  async function handlePlan() {
    setError(null);
    setPlanning(true);
    try {
      const actions = await onPlan(text);
      setPlanned(actions);
    } catch (err) {
      setPlanned(null);
      setError(err instanceof Error ? err.message : "Failed to plan task.");
    } finally {
      setPlanning(false);
    }
  }

  async function handleSend() {
    setError(null);
    setSending(true);
    try {
      await onSend(text);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to seal and send.");
    } finally {
      setSending(false);
    }
  }

  async function copyCiphertext() {
    if (!lastCiphertextHash) return;
    try {
      await navigator.clipboard.writeText(lastCiphertextHash);
      setCopiedCipher(true);
      setTimeout(() => setCopiedCipher(false), 1400);
    } catch {
      // ignore
    }
  }

  return (
    <Card className="panel" revealIndex={1}>
      <div className="panel-head">
        <h2>Task</h2>
        <p>
          Plain words in. Sealed with ML-KEM-1024 before it leaves your browser.
        </p>
      </div>

      <div className="panel-body">
        {loading ? (
          <div className="skeleton-stack" aria-busy="true">
            <div className="skeleton-bar" />
            <div className="skeleton-bar skeleton-bar--short" />
          </div>
        ) : (
          <>
            <div className="field">
              <label htmlFor="task-input">Task instructions</label>
              <textarea
                id="task-input"
                className="textarea"
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setPlanned(null);
                }}
                placeholder="Pay Supplier A 180 and Supplier B 220 for November."
              />
            </div>

            {!mandate && (
              <p className="empty-note">
                No mandate active. Sign a mandate above to plan and send a task.
              </p>
            )}

            <div className="task-actions">
              <Button
                variant="ghost"
                size="s"
                disabled={!mandate || planning || !text.trim()}
                onClick={handlePlan}
              >
                {planning ? "Planning…" : "Plan"}
              </Button>
              <Button
                variant="solid"
                size="s"
                disabled={!mandate || !planned || sending}
                onClick={handleSend}
              >
                {sending ? "Sealing…" : "Seal and send"}
              </Button>
            </div>

            {error && (
              <div className="inline-error" role="alert">
                <span>{error}</span>
                <button
                  type="button"
                  className="copy-btn"
                  onClick={planned ? handleSend : handlePlan}
                >
                  Try again
                </button>
              </div>
            )}

            {planned && (
              <>
                <div className="plan-list" aria-label="Planned actions">
                  {planned.map((item, idx) => (
                    <div
                      className="plan-row"
                      key={`${item.recipientAddress}-${idx}`}
                    >
                      <div className="plan-meta">
                        <span>{item.recipientLabel}</span>
                        <span>
                          {formatAmount(item.amount, mandate?.asset ?? "USDC")}
                        </span>
                      </div>
                      <span
                        className={`plan-check ${
                          item.violation
                            ? "plan-check--bad"
                            : "plan-check--ok"
                        }`}
                      >
                        {item.checkLabel}
                      </span>
                    </div>
                  ))}
                </div>

                <details className="json-details">
                  <summary>Agent output (JSON)</summary>
                  <pre>{JSON.stringify(planned, null, 2)}</pre>
                </details>
              </>
            )}

            {lastCiphertextHash && (
              <div className="sealed-chip">
                <span title={lastCiphertextHash}>
                  Sealed · ciphertext {shortHash(lastCiphertextHash, 6, 4)}
                </span>
                <button
                  type="button"
                  className="copy-btn"
                  aria-label={`Copy ${lastCiphertextHash}`}
                  onClick={copyCiphertext}
                >
                  {copiedCipher ? "Copied" : "Copy"}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </Card>
  );
}
