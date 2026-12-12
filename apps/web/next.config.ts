import type { NextConfig } from "next";

// The browser only ever talks to the Next.js origin; /api/* is proxied to Express.
// Same-origin means the session cookie just works, no CORS dance.
const api = process.env.API_INTERNAL_URL ?? "http://localhost:4000";

const nextConfig: NextConfig = {
  // Standalone output is only needed for the Docker image; on Windows the trace step needs symlink rights.
  output: process.env.NEXT_STANDALONE === "1" ? "standalone" : undefined,
  transpilePackages: ["@docchat/shared"],
  // Hide the floating Next.js dev indicator; it sat on top of the sidebar footer.
  devIndicators: false,
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${api}/api/:path*` }];
  },
};

export default nextConfig;
