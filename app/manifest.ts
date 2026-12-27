import type { MetadataRoute } from "next";

/** Lets buyers "install" ReMarket on Android/iOS home screens (PWA). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ReMarket — Find it nearby",
    short_name: "ReMarket",
    description: "Buy from trusted local sellers across Nigeria.",
    start_url: "/?source=pwa",
    scope: "/",
    display: "standalone",
    background_color: "#FFFFFF",
    theme_color: "#FF5A36",
    orientation: "portrait",
    categories: ["shopping"],
    icons: [{ src: "/icon.jpg", sizes: "1254x1254", type: "image/jpeg", purpose: "any" }],
  };
}
