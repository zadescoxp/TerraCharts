import type { MetadataRoute } from "next";
import { SITE } from "@/shell/site";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${SITE}/`, priority: 1 },
    { url: `${SITE}/terminal`, priority: 0.8 },
  ];
}
