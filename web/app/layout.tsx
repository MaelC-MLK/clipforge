import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Hooklip",
  description: "Studio de clipping : de la VOD au clip vertical publié.",
  icons: { apple: "/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Hooklip", statusBarStyle: "default" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning : le script ci-dessous peut ajouter la classe .dark avant que React ne prenne la main.
    <html lang="fr" suppressHydrationWarning>
      <head>
        {/* Avant l'affichage, sinon la page clignote en clair au chargement. */}
        <script dangerouslySetInnerHTML={{ __html: `try{if(localStorage.getItem("theme")==="dark")document.documentElement.classList.add("dark")}catch(e){}` }} />
      </head>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
