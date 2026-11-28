"use client";

import { formatCountdown } from "@/lib/format";

export function ChallengeTimer({
  windowEndsAt,
  now,
}: {
  windowEndsAt: number;
  now: number;
}) {
  const remaining = Math.max(0, windowEndsAt - now);
  const { short, progress } = formatCountdown(remaining);

  // Quantize screen reader label to 15-second buckets
  const quantizedRemaining = Math.ceil(remaining / 15000) * 15000;
  const { aria } = formatCountdown(quantizedRemaining);

  const radius = 8;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - Math.min(1, Math.max(0, progress)));

  return (
    <span className="timer" aria-label={aria}>
      <svg viewBox="0 0 22 22" fill="none" aria-hidden="true">
        <circle
          cx="11"
          cy="11"
          r={radius}
          stroke="rgba(255,255,255,.15)"
          strokeWidth="2"
        />
        <circle
          cx="11"
          cy="11"
          r={radius}
          stroke="var(--mint)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
        />
      </svg>
      <span aria-hidden="true">{short}</span>
    </span>
  );
}
