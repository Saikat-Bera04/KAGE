export const VIDEO_URL =
  "https://d2ol7oe51mr4n9.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/4b73c700-3112-4c07-bd48-0af2893dff7c.mp4";

export const POSTER_URL =
  "https://d2ol7oe51mr4n9.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/0bf7409c-9fa2-4bef-a49d-34903dcc91ad.png";

export const REPO_URL = "https://github.com/kage-protocol/kage";
export const DEMO_VIDEO_URL = "#demo";
export const SPEC_URL = "https://github.com/kage-protocol/kage/blob/main/SPEC.md";
export const THREAT_MODEL_URL =
  "https://github.com/kage-protocol/kage/blob/main/THREAT_MODEL.md";

export type NavLinkItem = {
  label: string;
  href: string;
  external?: boolean;
};

export const NAV_LINKS: NavLinkItem[] = [
  { label: "How it works", href: "#features" },
  { label: "Security", href: THREAT_MODEL_URL, external: true },
  { label: "Docs", href: SPEC_URL, external: true },
  { label: "GitHub", href: REPO_URL, external: true },
  { label: "Dashboard", href: "/dashboard" },
];

export const FRONT_RIBBON: string[] = [
  "AI proposes",
  "The rollup enforces",
  "ML-DSA-87 signatures",
  "ML-KEM-1024 encryption",
  "Mandate violation proofs",
  "Slashable operators",
  "Verified receipts",
  "Live on Diana testnet",
];

export const BACK_RIBBON: string[] = [
  "Post-quantum by default",
  "Built on QoreChain",
  "Build Before Q-Day",
  "Open source, MIT",
  "Testnet prototype",
];

export const BATCHES = [
  { name: "Batch #3", status: "Window open · 6 min left", progress: 40 },
  { name: "Batch #2", status: "Final", progress: 100 },
  { name: "Batch #1", status: "Final", progress: 100 },
] as const;
