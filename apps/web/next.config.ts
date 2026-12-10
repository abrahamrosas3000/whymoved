import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The core package ships TypeScript source.
  transpilePackages: ["@whymoved/core"],
  serverExternalPackages: ["grammy"],
};

export default nextConfig;
