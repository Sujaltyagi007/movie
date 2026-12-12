import type { NextConfig } from "next";

const imageBase = new URL(process.env.NEXT_PUBLIC_TMDB_IMAGE_BASE || "https://image.tmdb.org/t/p");

const nextConfig: NextConfig = {
  experimental: { agentFeedback: true },
  cacheComponents: true,
  partialPrefetching: true,
  images: {
    remotePatterns: [{ protocol: imageBase.protocol.replace(":", "") as "https", hostname: imageBase.hostname, pathname: `${imageBase.pathname.replace(/\/+$/, "")}/**`, search: "" }],
    qualities: [75, 90], minimumCacheTTL: 2_678_400
  },
  turbopack: {
    rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } },
  },
};

export default nextConfig;
