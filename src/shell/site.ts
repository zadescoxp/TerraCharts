/** The site's full address. Shared links, the sitemap and search engines need it. */
export const SITE = new URL(process.env.KINDE_SITE_URL || process.env.BETTER_AUTH_URL || "http://localhost:3300").origin;

export const NAME = "TerraCharts";
export const SOURCE = "https://github.com/zadescoxp/TerraCharts";
export const TAGLINE = "See where the market is hot";
/** For search results: what it is, in about 150 characters. */
export const SUMMARY =
  "Live charts, option chains, Greeks, volatility and big trades for crypto and stock perps. Seven exchanges on one screen. Free and open source.";

/** app/opengraph-image.jpg, for pages with their own preview text: Next.js drops the file there. */
export const IMAGE = { url: "/opengraph-image.jpg", width: 1200, height: 630, alt: "See where the market is hot. A live Bitcoin chart over a glowing thermal map." };
