import type { Metadata, Viewport } from "next";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-500.css";
import "@fontsource/inter/latin-700.css";
import "@fontsource/source-serif-4/latin-500.css";
import "./globals.css";
import { PwaBootstrap } from "@/components/app/PwaBootstrap";
import { ToastProvider } from "@/components/ui/Toast";
import { ThemeProvider } from "@/lib/ui/theme";
import { BOOT_SCRIPT } from "@/lib/ui/theme-boot";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "Flamme · les compliments de ta promo", template: "%s · Flamme" },
  description:
    "Vote anonymement pour les compliments de ta promo, reçois des flammes et partage-les en statut. Que du positif, entre étudiants de 18 ans et plus.",
  applicationName: "Flamme",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Flamme", statusBarStyle: "black-translucent" },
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
    siteName: "Flamme",
    locale: "fr_FR",
    title: "Flamme · les compliments de ta promo",
    description: "Que du positif : choisis des prénoms, reçois des flammes, partage-les en statut.",
  },
  twitter: { card: "summary_large_image" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // Thème clair par défaut ; le script inline puis la bascule de thème mettent la valeur à jour.
  themeColor: "#F4EDE0",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" suppressHydrationWarning>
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
