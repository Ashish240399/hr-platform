import type { MetadataRoute } from "next";
import { BRAND } from "@/config/brand";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${BRAND.name} HR`,
    short_name: BRAND.name,
    description: BRAND.description,
    start_url: "/app",
    display: "standalone",
    background_color: "#f7f7fb",
    theme_color: "#4f46e5",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
