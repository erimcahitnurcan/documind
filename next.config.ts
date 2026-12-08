import type { NextConfig } from "next";

// Sent with every response. script-src is not restricted: Next.js needs
// inline scripts unless every page uses nonces (dynamic rendering). XSS is
// prevented by rendering all user and model text as plain React text instead.
const SECURITY_HEADERS = [
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
  },
  // Older browsers without frame-ancestors: no embedding (clickjacking).
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      // Uploaded PDFs: if opened directly, they run in an opaque origin, so
      // scripts in a crafted PDF cannot reach the app or its API. (Rules
      // later in this list override earlier ones for the same header.)
      {
        source: "/api/documents/:id/file",
        headers: [{ key: "Content-Security-Policy", value: "sandbox; frame-ancestors 'none'" }],
      },
    ];
  },
  // The Docker build sets NEXT_STANDALONE=1 to emit .next/standalone: a
  // minimal server.js plus only the node_modules files the app needs.
  // Without it, `npm run start` (next start) works as usual.
  output: process.env.NEXT_STANDALONE === "1" ? "standalone" : undefined,
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
