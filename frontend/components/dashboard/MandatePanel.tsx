"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { explorerAddressUrl, explorerTxUrl, formatAmount, formatDuration, shortHash } from "@/lib/format";
import { DEMO_AGENT_KEY, DEMO_RECIPIENTS } from "@/lib/kage.mock";
import type { CreateMandateInput, LiveConfig, Mandate, Recipient } from "@/lib/types";

export function HashCopy({
  value,
  kind = "tx",
  head = 6,
  tail = 4,
}: {
  value: string;
  kind?: "tx" | "address";
  head?: number;
  tail?: number;
}) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // ignore clipboard denial
    }
  }

  const href =
    kind === "address" ? explorerAddressUrl(value) : explorerTxUrl(value);

  return (
    <span className="hash-group">
      <a
        className="hash-link"
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        title={value}
      >
        {shortHash(value, head, tail)}
      </a>
      <button
        type="button"
        className="copy-btn"
        aria-label={`Copy ${value}`}
        onClick={handleCopy}
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </span>
  );
}

export function MandatePanel({
  mandate,
  loading,
  mode,
  now,
  onCreate,
  onRevoke,
  live,
}: {
  mandate: Mandate | null;
  loading: boolean;
  mode: "mock" | "live";
  now: number;
  onCreate: (input: CreateMandateInput) => Promise<unknown>;
  onRevoke: (id: string) => Promise<void>;
  live?: LiveConfig;
}) {
  const [agentKey, setAgentKey] = useState(
    mode === "mock" ? DEMO_AGENT_KEY : ""
  );
  const [recipients, setRecipients] = useState<Recipient[]>(
    mode === "mock" ? DEMO_RECIPIENTS : []
  );
  const [recLabel, setRecLabel] = useState("");
  const [recAddr, setRecAddr] = useState("");
  const [perTxCap, setPerTxCap] = useState("250");
  const [totalCap, setTotalCap] = useState("500");
  const [expiresInHours, setExpiresInHours] = useState("24");
  const [submitting, setSubmitting] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);

  // Live mode: prefill the agent's advertised ML-DSA-87 key.
  useEffect(() => {
    if (mode === "live" && live?.agentKey && !agentKey) setAgentKey(live.agentKey);
  }, [mode, live?.agentKey, agentKey]);

  const useCliFallback = mode === "live" && live !== undefined && !live.canSignMandate;
  const cliCommand = live
    ? [
        "KAGE_PRIVATE_KEY=<your EVM key> kage mandate create --keys <your keys.json>",
        `  --rpc ${live.rpcUrl} --chain-id ${live.chainId} --address ${live.settlement}`,
        `  --asset ${live.asset}`,
        `  --recipients ${recipients.map((r) => r.address).join(",") || "<0xA,0xB>"}`,
        `  --per-tx-cap ${perTxCap} --total-cap ${totalCap} --expires-in ${Number(expiresInHours) * 3600}`,
        agentKey && live.agentKey && agentKey.trim() === live.agentKey
          ? `  --agent-url ${live.agentUrl} --register`
          : `  --agent-key ${agentKey.trim() || "<agent ML-DSA-87 key>"} --register`,
      ].join(" \\\n")
    : "";

  async function copyCommand() {
    try {
      await navigator.clipboard.writeText(cliCommand);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1400);
    } catch {
      // ignore clipboard denial
    }
    void handleSubmit();
  }

  function addRecipient() {
    const label = recLabel.trim();
    const address = recAddr.trim();
    if (!label || !address) {
      setError("Enter both a recipient label and address.");
      return;
    }
    if (recipients.length >= 8) {
      setError("Maximum 8 approved recipients per mandate.");
      return;
    }
    setError(null);
    setRecipients((prev) => [...prev, { label, address }]);
    setRecLabel("");
    setRecAddr("");
  }

  function removeRecipient(idx: number) {
    setRecipients((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleSubmit(e?: FormEvent) {
    if (e) e.preventDefault();
    const perTx = Number(perTxCap);
    const total = Number(totalCap);

    if (!agentKey.trim()) {
      setError("Agent key is required.");
      return;
    }
    if (recipients.length === 0) {
      setError("Add at least one approved recipient.");
      return;
    }
    if (!Number.isFinite(perTx) || perTx <= 0) {
      setError("Per-payment cap must be greater than zero.");
      return;
    }
    if (!Number.isFinite(total) || total < perTx) {
      setError("Total budget must be at least the per-payment cap.");
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await onCreate({
        agentKey: agentKey.trim(),
        recipients,
        perTxCap: perTx,
        totalCap: total,
        expiresInHours: Number(expiresInHours),
        asset: "USDC",
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to sign and deposit."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRevoke() {
    if (!mandate) return;
    setError(null);
    setSubmitting(true);
    try {
      await onRevoke(mandate.id);
      setConfirmRevoke(false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to revoke mandate."
      );
    } finally {
      setSubmitting(false);
    }
  }

  const spendPct = mandate
    ? Math.min(100, (mandate.spent / Math.max(1, mandate.totalCap)) * 100)
    : 0;

  return (
    <Card className="panel" revealIndex={0}>
      <div className="panel-head">
        <h2>Mandate</h2>
        <p>The rules your agent can never break.</p>
      </div>

      <div className="panel-body">
        {loading ? (
          <div className="skeleton-stack" aria-busy="true">
            <div className="skeleton-bar" />
            <div className="skeleton-bar skeleton-bar--short" />
            <div className="skeleton-bar" />
          </div>
        ) : mandate ? (
          <div>
            <dl className="dl">
              <div className="dl-row">
                <dt>Mandate ID</dt>
                <dd>
                  <HashCopy value={mandate.id} />
                </dd>
              </div>
              <div className="dl-row">
                <dt>Agent</dt>
                <dd>
                  <HashCopy value={mandate.agentKey} kind="address" />
                </dd>
              </div>
              <div className="dl-row">
                <dt>Recipients</dt>
                <dd>
                  {mandate.recipients.map((r) => (
                    <span className="addr-chip" key={r.address} title={r.address}>
                      <span>{r.label}</span>
                      <span className="addr-chip-sub">
                        {shortHash(r.address, 5, 3)}
                      </span>
                    </span>
                  ))}
                </dd>
              </div>
              <div className="dl-row">
                <dt>Per-payment cap</dt>
                <dd>{formatAmount(mandate.perTxCap, mandate.asset)}</dd>
              </div>
              <div className="dl-row">
                <dt>Total budget</dt>
                <dd>{formatAmount(mandate.totalCap, mandate.asset)}</dd>
              </div>
              <div className="dl-row">
                <dt>Expires</dt>
                <dd>
                  {mandate.revokedAt
                    ? "Revoked"
                    : formatDuration(mandate.expiresAt - now)}
                </dd>
              </div>
            </dl>

            <div className="spend-bar">
              <div className="spend-bar-head">
                <span>Spent</span>
                <span>
                  {formatAmount(mandate.spent, mandate.asset)} /{" "}
                  {formatAmount(mandate.totalCap, mandate.asset)}
                </span>
              </div>
              <div className="spend-track" aria-hidden="true">
                <div
                  className={`spend-fill ${
                    spendPct > 90 ? "spend-fill--high" : ""
                  }`.trim()}
                  style={{ width: `${spendPct}%` }}
                />
              </div>
            </div>

            {mandate.revokedAt ? (
              <p className="empty-note">
                Mandate revoked. Later spends will be provable as V6.
              </p>
            ) : confirmRevoke ? (
              <div className="confirm-row">
                <span>
                  Revoke this mandate? Later spends will be provable as V6.
                </span>
                <div className="confirm-actions">
                  <Button
                    variant="ghost"
                    size="s"
                    small
                    disabled={submitting}
                    onClick={() => setConfirmRevoke(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="solid"
                    size="s"
                    small
                    disabled={submitting}
                    onClick={handleRevoke}
                  >
                    Revoke
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                variant="ghost"
                size="s"
                onClick={() => setConfirmRevoke(true)}
              >
                Revoke mandate
              </Button>
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div className="field">
              <label htmlFor="mandate-agent">Agent key</label>
              <input
                id="mandate-agent"
                className="input"
                type="text"
                value={agentKey}
                onChange={(e) => setAgentKey(e.target.value)}
                placeholder="0x..."
              />
            </div>

            <div className="field">
              <label htmlFor="mandate-rec-label">
                Approved recipients (max 8)
              </label>
              <div className="recipient-add">
                <input
                  id="mandate-rec-label"
                  className="input"
                  type="text"
                  value={recLabel}
                  onChange={(e) => setRecLabel(e.target.value)}
                  placeholder="Label"
                  aria-label="Recipient label"
                />
                <input
                  id="mandate-rec-addr"
                  className="input"
                  type="text"
                  value={recAddr}
                  onChange={(e) => setRecAddr(e.target.value)}
                  placeholder="0xAddress"
                  aria-label="Recipient address"
                />
                <Button
                  variant="ghost"
                  size="s"
                  onClick={addRecipient}
                >
                  Add
                </Button>
              </div>
              {recipients.length > 0 && (
                <div className="chip-list">
                  {recipients.map((r, idx) => (
                    <span className="addr-chip" key={`${r.address}-${idx}`}>
                      <span>{r.label}</span>
                      <span className="addr-chip-sub">
                        {shortHash(r.address, 5, 3)}
                      </span>
                      <button
                        type="button"
                        className="chip-remove"
                        aria-label={`Remove ${r.label}`}
                        onClick={() => removeRecipient(idx)}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="field-row">
              <div className="field">
                <label htmlFor="mandate-pertx">Per-payment cap (USDC)</label>
                <input
                  id="mandate-pertx"
                  className="input"
                  type="number"
                  min="1"
                  step="any"
                  value={perTxCap}
                  onChange={(e) => setPerTxCap(e.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="mandate-total">Total budget (USDC)</label>
                <input
                  id="mandate-total"
                  className="input"
                  type="number"
                  min="1"
                  step="any"
                  value={totalCap}
                  onChange={(e) => setTotalCap(e.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="mandate-expiry">Expires in</label>
              <select
                id="mandate-expiry"
                className="select"
                value={expiresInHours}
                onChange={(e) => setExpiresInHours(e.target.value)}
              >
                <option value="1">1 h</option>
                <option value="24">24 h</option>
                <option value="168">7 days</option>
              </select>
            </div>

            {useCliFallback ? (
              <div className="field">
                <label htmlFor="mandate-cli">Sign and deposit from your terminal</label>
                <p className="quiet-note">
                  QoreX cannot sign an ML-DSA-87 mandate yet. Run this with your post-quantum
                  key file; the mandate appears here when MandateRegistered lands.
                </p>
                <details className="json-details" open>
                  <summary>kage mandate create</summary>
                  <pre id="mandate-cli">{cliCommand}</pre>
                </details>
                <Button
                  variant="solid"
                  size="s"
                  full
                  disabled={recipients.length === 0}
                  onClick={copyCommand}
                >
                  {copiedCmd ? "Copied" : submitting ? "Waiting for MandateRegistered…" : "Copy command"}
                </Button>
              </div>
            ) : (
              <Button
                type="submit"
                variant="solid"
                size="s"
                full
                disabled={submitting}
              >
                {submitting ? "Signing…" : "Sign and deposit"}
              </Button>
            )}
          </form>
        )}

        {error && (
          <div className="inline-error" role="alert">
            <span>{error}</span>
            <button
              type="button"
              className="copy-btn"
              onClick={() => (mandate ? handleRevoke() : handleSubmit())}
            >
              Try again
            </button>
          </div>
        )}
      </div>
    </Card>
  );
}
