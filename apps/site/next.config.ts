import type { NextConfig } from "next";
import path from "node:path";
import { SITE } from "./site.ts";

const base = new URL(SITE.url).pathname.replace(/\/$/, "");
const config: NextConfig = {
  output: "export", // plain files, for any free host
  trailingSlash: true,
  ...(base && { basePath: base }),
  turbopack: { root: path.join(import.meta.dirname, "../..") },
};
export default config;
