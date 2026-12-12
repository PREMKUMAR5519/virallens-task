import type { NextConfig } from "next";

// The browser only ever talks to the Next.js origin; /api/* is proxied to Express.
// Same-origin means the session cookie just works, no CORS dance.
const api = process.env.API_INTERNAL_URL ?? "http://localhost:4000";

const nextConfig: NextConfig = {
  output: "standalone",
  transpilePackages: ["@docchat/shared"],
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${api}/api/:path*` }];
  },
};

export default nextConfig;
