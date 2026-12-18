import type { MetadataRoute } from "next";
import { NAME, SUMMARY } from "@/shell/site";

/** Lets phones and desktops install the terminal as an app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: NAME,
    short_name: NAME,
    description: SUMMARY,
    id: "/terminal",
    start_url: "/terminal",
    display: "standalone",
    background_color: "#05070c",
    theme_color: "#05070c",
    categories: ["finance"],
    icons: [
      { src: "/icons/192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
