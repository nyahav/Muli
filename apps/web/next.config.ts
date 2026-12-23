import type { NextConfig } from "next";
import path from "node:path";

const root = path.join(import.meta.dirname, "../..");
const config: NextConfig = { transpilePackages: ["@muli/core"], turbopack: { root }, outputFileTracingRoot: root };
export default config;
