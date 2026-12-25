import type { MetadataRoute } from "next";
import { SITE } from "../site.ts";

export const dynamic = "force-static";
export default function sitemap(): MetadataRoute.Sitemap {
  return ["", "agent/", "terms/", "privacy/", "accessibility/"].map((page) => ({ url: SITE.url + page }));
}
