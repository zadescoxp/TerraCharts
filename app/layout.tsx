import type { Metadata, Viewport } from "next";
import { Host_Grotesk } from "next/font/google";
import { Analytics } from "@/shell/Analytics";
import { NAME, SITE, SUMMARY, TAGLINE } from "@/shell/site";
import "./globals.css";

const hostGrotesk = Host_Grotesk({
  subsets: ["latin", "latin-ext"],
  variable: "--font-host-grotesk",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  applicationName: NAME,
  title: { default: `${NAME}: live crypto charts, options and flow`, template: `%s | ${NAME}` },
  description: SUMMARY,
  openGraph: {
    type: "website",
    siteName: NAME,
    title: `${TAGLINE} | ${NAME}`,
    description: "Live charts, options and flow for crypto and stocks. Seven exchanges on one screen.",
    url: "/",
    locale: "en_US",
  },
  twitter: { card: "summary_large_image" },
  robots: { index: true, follow: true, "max-image-preview": "large" },
  appleWebApp: { capable: true, title: NAME, statusBarStyle: "black" },
  // Phones would turn prices into phone number links.
  formatDetection: { telephone: false, email: false, address: false },
};

export const viewport: Viewport = {
  themeColor: "#05070c",
  colorScheme: "dark",
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={hostGrotesk.variable}>
      <body>
        {children}
        <Analytics />
      </body>
    </html>
  );
}
