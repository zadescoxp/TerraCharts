import type { Metadata } from "next";
import { IMAGE, NAME } from "@/shell/site";
import { TerminalLoader } from "@/shell/TerminalLoader";

const description = "Candles, order flow, option chains, Greeks and dealer gamma in windows you arrange yourself. Live from seven exchanges, right in your browser.";

export const metadata: Metadata = {
  title: "Live terminal",
  description,
  alternates: { canonical: "/terminal" },
  openGraph: { type: "website", siteName: NAME, title: `Live terminal | ${NAME}`, description, url: "/terminal", locale: "en_US", images: IMAGE },
};

export default function Page() {
  return <TerminalLoader />;
}
