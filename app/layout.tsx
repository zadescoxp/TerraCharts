import type { Metadata, Viewport } from "next";
import { Host_Grotesk } from "next/font/google";
import "./globals.css";

const hostGrotesk = Host_Grotesk({
  subsets: ["latin", "latin-ext"],
  variable: "--font-host-grotesk",
  display: "swap",
});

export const metadata: Metadata = {
  title: "TerraCharts — crypto futures, perps & options terminal",
  description:
    "Open-source terminal for crypto futures, perpetuals and options: charts, drawing tools, indicators, option chains, Greeks, volatility surfaces and dealer gamma.",
};

export const viewport: Viewport = {
  themeColor: "#05070c",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={hostGrotesk.variable}>
      <body>{children}</body>
    </html>
  );
}
