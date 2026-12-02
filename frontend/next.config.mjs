/** @type {import('next').NextConfig} */
const REST = process.env.KAGE_REST_URL || "https://api-testnet.qore.host";

const nextConfig = {
  // The test runner builds mock and live side by side (NEXT_PUBLIC_* are baked in at build time).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // @kage/sdk is a workspace package shipped as ESM.
  transpilePackages: ["@kage/sdk"],
  async rewrites() {
    // The public QoreChain REST endpoint sends no CORS headers; proxy it for the
    // browser's ML-KEM key registry lookup (same approach as the guestbook example).
    return [{ source: "/lcd/:path*", destination: `${REST}/:path*` }];
  },
  webpack(config) {
    // wagmi / WalletConnect optional deps that are not used in the browser bundle.
    config.externals = [...(config.externals || []), "pino-pretty", "lokijs", "encoding"];
    // Optional payment SDKs pulled in by an unused Coinbase connector inside wagmi.
    config.resolve.alias = {
      ...config.resolve.alias,
      "@x402/core": false,
      "@x402/evm": false,
      "@x402/svm": false,
      "@react-native-async-storage/async-storage": false,
    };
    return config;
  },
};

export default nextConfig;
