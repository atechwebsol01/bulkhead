import type { NextConfig } from "next";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // A stray lockfile higher up the tree otherwise makes Next guess the wrong
  // workspace root. Pin it to this package.
  outputFileTracingRoot: projectRoot,
  eslint: {
    // Lint is a separate, explicit step (`npm run lint`).
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
