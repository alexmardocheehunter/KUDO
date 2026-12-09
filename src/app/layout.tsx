import type { Metadata, Viewport } from "next";
import "@fontsource/gelasio/latin-400.css";
import "@fontsource/gelasio/latin-400-italic.css";
import "@fontsource/gelasio/latin-500.css";
import "@fontsource/gelasio/latin-700.css";
import "./globals.css";
import { PwaBootstrap } from "@/components/app/PwaBootstrap";
import { ToastProvider } from "@/components/ui/Toast";
import { ThemeProvider } from "@/lib/ui/theme";
import { BOOT_SCRIPT } from "@/lib/ui/theme-boot";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "Kudo · La hype se vote ici.", template: "%s · Kudo" },
  description:
    "La hype se vote ici. Vote anonymement pour les prénoms de ta communauté, reçois des Kudos et partage-les en statut. Que du positif, entre personnes de 18 ans et plus.",
  applicationName: "Kudo",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Kudo", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false, email: false, address: false },
  icons: {
    icon: [
      { url: "/icons/icon.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  openGraph: {
    type: "website",
    siteName: "Kudo",
    locale: "fr_FR",
    title: "Kudo · La hype se vote ici.",
    description: "Que du positif : vote pour des prénoms, reçois des Kudos, partage-les en statut.",
  },
  twitter: { card: "summary_large_image" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // Jour par défaut (blanc) ; le script inline puis la bascule de thème mettent la valeur à jour.
  themeColor: "#FFFFFF",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" data-mode="jour" data-theme="corail" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT }} />
      </head>
      <body>
        <ThemeProvider>
          <ToastProvider>
            {children}
            <PwaBootstrap />
          </ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
