import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  axes: ["opsz"],
  display: "block",
  variable: "--font-inter",
});

export const metadata: Metadata = {
  title: "Kage — AI proposes. The rollup enforces.",
  description:
    "Give AI agents a budget they cannot break, enforced on chain, post-quantum.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#000000",
};

const INTRO_SCRIPT = `(function(){var d=document.documentElement;d.classList.add("js");if(window.matchMedia&&window.matchMedia("(prefers-reduced-motion:reduce)").matches)return;d.classList.add("intro");setTimeout(function(){d.classList.remove("intro","intro-play")},5000)})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: INTRO_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
