const DEFAULT_EXPLORER = "https://explorer.diana.qorechain.net";

export function getExplorerUrl(): string {
  const env = process.env.NEXT_PUBLIC_EXPLORER_URL;
  return env && env.trim().length > 0 ? env.replace(/\/$/, "") : DEFAULT_EXPLORER;
}

export function explorerTxUrl(txHash: string): string {
  return `${getExplorerUrl()}/tx/${txHash}`;
}

export function explorerAddressUrl(address: string): string {
  return `${getExplorerUrl()}/address/${address}`;
}

export function shortHash(value: string, head = 6, tail = 4): string {
  if (!value) return "";
  if (value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export function formatAmount(amount: number, asset = "USDC"): string {
  const formatted = Number.isInteger(amount)
    ? amount.toString()
    : amount.toFixed(2);
  return `${formatted} ${asset}`;
}

export function formatDuration(ms: number): string {
  if (ms <= 0) return "Expired";
  const totalSec = Math.floor(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  if (days > 0) return `in ${days}d ${hours}h`;
  if (hours > 0) return `in ${hours}h ${mins}m`;
  if (mins > 0) return `in ${mins}m`;
  return `in ${totalSec}s`;
}

export function formatCountdown(ms: number): {
  short: string;
  aria: string;
  progress: number;
} {
  const clamped = Math.max(0, ms);
  const totalSec = Math.ceil(clamped / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const short = `${mins}:${secs.toString().padStart(2, "0")} left`;
  const aria = `Challenge window, ${mins} ${mins === 1 ? "minute" : "minutes"} ${secs} ${secs === 1 ? "second" : "seconds"} left`;
  const windowTotal = 10 * 60 * 1000;
  const elapsed = Math.min(windowTotal, Math.max(0, windowTotal - clamped));
  return {
    short,
    aria,
    progress: elapsed / windowTotal,
  };
}

export function formatRelativeTime(timestamp: number, now = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (diffSec < 5) return "just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  return `${hours}h ago`;
}
