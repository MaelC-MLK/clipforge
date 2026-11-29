import type { MetadataRoute } from "next";

// Hooklip installable sur l'écran d'accueil du téléphone : ouvre directement la validation des moments.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Hooklip",
    short_name: "Hooklip",
    description: "Studio de clipping : de la VOD au clip vertical publié.",
    start_url: "/app",
    scope: "/",
    display: "standalone",
    background_color: "#f1effb",
    theme_color: "#5b45e0",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [{ name: "Valider les moments", url: "/app/valider" }],
  };
}
