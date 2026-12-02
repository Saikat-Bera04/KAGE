import type { Metadata } from "next";

// The dashboard page is a client component; its title comes from this server layout
// (found by the stage 6c axe check: /dashboard was served without a <title>).
export const metadata: Metadata = {
  title: "Dashboard · Kage",
  description: "Mandates, sealed tasks, batches, watchtower alerts and receipts.",
};

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return children;
}
