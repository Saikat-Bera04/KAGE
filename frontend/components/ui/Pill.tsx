import type { ReactNode } from "react";

export function StaticPill({
  chip,
  label,
  className = "",
}: {
  chip: string;
  label: string;
  className?: string;
}) {
  return (
    <span className={`pill pill--static ${className}`.trim()}>
      <span className="chip">{chip}</span>
      <span className="pill-label">{label}</span>
    </span>
  );
}

export function StatusPill({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={`status-pill ${className}`.trim()}>{children}</span>
  );
}
