import type { MetadataRoute } from "next";
import { topics } from "@/lib/java-topics";

import { publicQuestions } from "@/lib/public-questions";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const questions = await publicQuestions();
  const site = process.env.SITE_URL || "https://www.efrewew.icu";
  return ["/", "/quiz", "/questions", ...topics.map(t => "/java/" + t.slug),
    ...(questions ?? []).map(q => "/questions/" + q.id)].map(path => ({ url: new URL(path, site).href }));
}
