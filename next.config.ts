import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
