"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { StatusDot } from "@/components/ui/StatusDot";
import { formatRelativeTime } from "@/lib/format";
import { VIOLATION_LABELS, type Alert } from "@/lib/types";
import { HashCopy } from "./MandatePanel";

export function BreachBanner({ alerts }: { alerts: Alert[] }) {
  const [bannerAlert, setBannerAlert] = useState<Alert | null>(null);
  const seenIds = useRef<Set<string>>(new Set());

  useEffect(() => {
    // Reset (or a fresh feed) removed the alert the banner shows: hide it.
    if (bannerAlert && !alerts.some((a) => a.id === bannerAlert.id)) {
      setBannerAlert(null);
      return;
    }
    const latestBreach = alerts.find((a) => a.kind === "breach-proven");
    if (!latestBreach || seenIds.current.has(latestBreach.id)) return;
    seenIds.current.add(latestBreach.id);
    setBannerAlert(latestBreach);
  }, [alerts, bannerAlert]);

  // Hide 6 s after a breach appears. Keyed on the banner alone, so later alerts (the
  // slash that follows every breach) do not cancel the timer and leave it up forever.
  useEffect(() => {
    if (!bannerAlert) return;
    const t = setTimeout(() => setBannerAlert(null), 6000);
    return () => clearTimeout(t);
  }, [bannerAlert]);

  if (!bannerAlert) return null;

  const slashAlert = alerts.find(
    (a) => a.kind === "slashed" && a.batchNo === bannerAlert.batchNo
  );
  const code = bannerAlert.violation ?? "V2";
  const label = VIOLATION_LABELS[code].toLowerCase();

  return (
    <div className="breach-banner" role="alert">
      <span>
        Mandate breach proven: {code} · {label}. Batch #{bannerAlert.batchNo}{" "}
        rejected, operator slashed.
      </span>
      <HashCopy value={(slashAlert ?? bannerAlert).txHash} />
    </div>
  );
}

export function AlertFeed({
  alerts,
  loading,
  now,
}: {
  alerts: Alert[];
  loading: boolean;
  now: number;
}) {
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? alerts : alerts.slice(0, 8);

  return (
    <Card className="panel" revealIndex={3}>
      <div className="panel-head">
        <h2>Watchtower</h2>
        <p>What happened, in order.</p>
      </div>

      <div className="panel-body">
        {loading ? (
          <div className="skeleton-stack" aria-busy="true">
            <div className="skeleton-bar" />
            <div className="skeleton-bar skeleton-bar--short" />
          </div>
        ) : alerts.length === 0 ? (
          <p className="empty-note">
            No watchtower events yet. Submit a batch to monitor it here.
          </p>
        ) : (
          <>
            <div className="alert-list" aria-live="polite">
              {visible.map((item) => {
                const tone =
                  item.kind === "finalized" || item.kind === "withdrawn"
                    ? "mint"
                    : item.kind === "breach-proven" || item.kind === "slashed"
                    ? "violet"
                    : "muted";

                return (
                  <div className="alert-row" key={item.id}>
                    <div className="alert-left">
                      <StatusDot tone={tone} />
                      <span className="alert-text">{item.text}</span>
                    </div>
                    <div className="alert-right">
                      <span>{formatRelativeTime(item.at, now)}</span>
                      <HashCopy value={item.txHash} />
                    </div>
                  </div>
                );
              })}
            </div>

            {alerts.length > 8 && (
              <div className="show-all-btn">
                <Button
                  variant="ghost"
                  size="s"
                  small
                  onClick={() => setShowAll((prev) => !prev)}
                >
                  {showAll ? "Show fewer" : `Show all (${alerts.length})`}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </Card>
  );
}
