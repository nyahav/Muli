import type { NextConfig } from "next";
import path from "node:path";

const root = path.join(import.meta.dirname, "../..");
const config: NextConfig = {
  transpilePackages: ["@muli/core"],
  turbopack: { root },
  outputFileTracingRoot: root,
  poweredByHeader: false,
  ...(process.env.MULI_STANDALONE && { output: "standalone" as const }), // only for the server image, "next start" can't run it
  headers: async () => [
    { source: "/:path*", headers: [
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
    ] },
    { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
  ],
};
export default config;
