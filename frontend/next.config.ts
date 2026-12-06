import type { NextConfig } from "next";
import path from "node:path";

const securityHeaders = [
  // Prevent clickjacking
  { key: "X-Frame-Options",        value: "DENY" },
  // Stop MIME-type sniffing
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Don't send referrer to external origins
  { key: "Referrer-Policy",        value: "strict-origin-when-cross-origin" },
  // Disable interest-cohort tracking
  { key: "Permissions-Policy",     value: "interest-cohort=()" },
  // CSP: wallet extensions need unsafe-inline/unsafe-eval for injected scripts;
  // connect-src https: covers any RPC endpoint without locking to a specific URL
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "connect-src 'self' https: wss://relay.walletconnect.com wss://relay.walletconnect.org",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "img-src 'self' data: https:",
      "frame-ancestors 'none'",
    ].join("; "),
  },
];

const nextConfig: NextConfig = {
  // Include the shared on-chain deployment registry outside frontend/.
  turbopack: {
    root: path.resolve(__dirname, ".."),
  },

  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
