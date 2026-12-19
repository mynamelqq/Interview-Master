import type { MetadataRoute } from "next";
import { topics } from "@/lib/java-topics";

export default function sitemap(): MetadataRoute.Sitemap {
  const site = process.env.SITE_URL || "https://www.efrewew.icu";
  return ["/", ...topics.map((t) => "/java/" + t.slug)].map((path) => ({ url: new URL(path, site).href }));
}
