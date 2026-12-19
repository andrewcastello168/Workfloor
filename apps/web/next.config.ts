import { loadEnvFile } from "node:process";
import { existsSync } from "node:fs";
import type { NextConfig } from "next";

if (existsSync("../../.env")) loadEnvFile("../../.env");
const config: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
          },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
  allowedDevOrigins: ["127.0.0.1"],
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `http://127.0.0.1:${process.env.API_PORT ?? 4000}/:path*` },
    ];
  },
};
export default config;
