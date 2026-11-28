"use client";

import { useState } from "react";
import { Card } from "@/components/ui/Card";
import { StatusPill } from "@/components/ui/Pill";
import { StatusDot } from "@/components/ui/StatusDot";
import { formatAmount, shortHash } from "@/lib/format";
import { VIOLATION_LABELS, type Batch } from "@/lib/types";
import { ChallengeTimer } from "./ChallengeTimer";
import { HashCopy } from "./MandatePanel";

export function BatchList({
  batches,
  loading,
  now,
  asset = "USDC",
}: {
  batches: Batch[];
  loading: boolean;
  now: number;
  asset?: string;
}) {
  const [expandedNo, setExpandedNo] = useState<number | null>(null);

  return (
    <Card className="panel" revealIndex={2}>
      <div className="panel-head">
        <h2>Batches</h2>
        <p>Signed by the operator, checked by the watchtower.</p>
      </div>

      <div className="panel-body">
        {loading ? (
          <div className="skeleton-stack" aria-busy="true">
            <div className="skeleton-bar" />
            <div className="skeleton-bar skeleton-bar--short" />
            <div className="skeleton-bar" />
          </div>
        ) : batches.length === 0 ? (
          <p className="empty-note">
            No batches yet. Send a task to create one.
          </p>
        ) : (
          <div className="batch-list">
            {batches.map((batch) => {
              const isOpen = expandedNo === batch.no;
              return (
                <div className="batch-item" key={batch.no}>
                  <button
                    type="button"
                    className="batch-trigger"
                    aria-expanded={isOpen}
                    onClick={() =>
                      setExpandedNo((prev) =>
                        prev === batch.no ? null : batch.no
                      )
                    }
                  >
                    <div className="batch-left">
                      <span className="batch-no">Batch #{batch.no}</span>
                      <span className="batch-leaves-count">
                        {batch.leafCount}{" "}
                        {batch.leafCount === 1 ? "leaf" : "leaves"}
                      </span>
                    </div>

                    <div className="batch-right">
                      {batch.status === "pending" ? (
                        <StatusPill>
                          <ChallengeTimer
                            windowEndsAt={batch.windowEndsAt}
                            now={now}
                          />
                        </StatusPill>
                      ) : batch.status === "final" ? (
                        <StatusPill>
                          <StatusDot tone="mint" />
                          <span>Final</span>
                        </StatusPill>
                      ) : (
                        <StatusPill>
                          <StatusDot tone="violet" />
                          <span>
                            Rejected
                            {batch.violation ? ` · ${batch.violation}` : ""}
                          </span>
                        </StatusPill>
                      )}
                    </div>
                  </button>

                  {isOpen && (
                    <div className="batch-expand">
                      <div className="dl-row">
                        <span className="leaf-sub">Submit tx</span>
                        <HashCopy value={batch.txHash} />
                      </div>
                      {batch.leaves.map((leaf) => {
                        const isBad =
                          batch.status === "rejected" &&
                          batch.violatingLeafSeq === leaf.seq;
                        return (
                          <div
                            key={leaf.hash}
                            className={`leaf-row ${
                              isBad ? "leaf-row--bad" : ""
                            }`.trim()}
                          >
                            <div className="leaf-main">
                              <span className="leaf-sub">#{leaf.seq}</span>
                              <span>
                                {leaf.recipientLabel ||
                                  shortHash(leaf.recipient)}
                              </span>
                              <span>{formatAmount(leaf.amount, asset)}</span>
                              <span className="leaf-sub">
                                spentAfter {leaf.spentAfter}
                              </span>
                            </div>
                            {isBad && batch.violation && (
                              <span className="leaf-violation">
                                {batch.violation} ·{" "}
                                {VIOLATION_LABELS[batch.violation]}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Card>
  );
}
