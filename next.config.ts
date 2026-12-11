import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 192.168.2.109 = this laptop on Wi-Fi, so a phone can open the dev server (prototype testing).
  allowedDevOrigins: ["127.0.0.1", "192.168.2.109"],
  // Next 16.3 + Vercel's adapter skips next-server.js.nft.json when standalone
  // is on; Vercel ignores standalone anyway. Keep it for Docker / self-host.
  ...(process.env.VERCEL ? {} : { output: "standalone" as const }),
  turbopack: {
    root: process.cwd(),
  },
  experimental: {
    turbopackMinify: false,
  },
};

export default nextConfig;
