import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = "https://dspaiindicator.com";
  const now = new Date();
  const routes = [
    "",
    "/pricing",
    "/blog",
    "/about",
    "/faq",
    "/docs/research-methodology",
    "/docs/disclaimer",
    "/docs/privacy",
    "/docs/terms",
  ];

  return routes.map((route) => ({
    url: `${baseUrl}${route}`,
    lastModified: now,
    changeFrequency: route === "" || route === "/blog" ? "weekly" : "monthly",
    priority: route === "" ? 1.0 : 0.7,
  }));
}
