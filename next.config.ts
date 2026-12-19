import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

const nextConfig: NextConfig = {
  agentRules: false,
  serverExternalPackages: ["alipay-sdk"],
  devIndicators: false,
  async headers() {
    return [{
      source: "/:private(operations|workspace|practice|api|knowledge|visuals)/:path*",
      headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow, noarchive, noimageindex, nosnippet" }],
    }];
  },
  turbopack: {
    root: process.cwd(),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

const configureNext = (phase: string): NextConfig => ({
  ...nextConfig,
  distDir: phase === PHASE_DEVELOPMENT_SERVER ? ".next-dev" : ".next",
});

export default configureNext;
