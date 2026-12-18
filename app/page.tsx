import { Archivo } from "next/font/google";
import Link from "next/link";
import type { Metadata } from "next";
import { Logo } from "@/shell/Logo";
import { NAME, SITE, SOURCE, SUMMARY, TAGLINE } from "@/shell/site";
import { Cool } from "@/landing/Cool";
import { Heat } from "@/landing/Heat";
import { FeatureWindow, HeroStage, ThermalMark } from "@/landing/client";
import "@/landing/landing.css";

// The logo's typeface, for headlines only.
const archivo = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-archivo", display: "swap" });

export const metadata: Metadata = { alternates: { canonical: "/" } };

const FEATURES = [
  { title: "Every strike, side by side", text: "Calls, puts and Greeks from four exchanges.", panel: "options-chain", side: "right", params: { channel: "teal" } },
  { title: "Follow the big trades", text: "Large option trades, as they print.", panel: "options-flow", side: "left" },
  { title: "See volatility in 3D", text: "Every strike and expiry at once.", panel: "options-surface", side: "full", params: { view: "3d" } },
  { title: "Know where dealers hedge", text: "Gamma at every strike, and where it flips.", panel: "options-gex", side: "right" },
  { title: "Compare funding everywhere", text: "Every exchange, one table.", panel: "funding", side: "left" },
] as const;

const VENUES = [
  ["binance", "Binance"], ["bybit", "Bybit"], ["okx", "OKX"], ["deribit", "Deribit"],
  ["hyperliquid", "Hyperliquid"], ["bitget", "Bitget"], ["gate", "Gate"],
] as const;

/** Tells search engines what this is, in their own format. */
const ABOUT = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: NAME,
  url: SITE,
  description: SUMMARY,
  image: `${SITE}/opengraph-image.jpg`,
  applicationCategory: "FinanceApplication",
  operatingSystem: "Any",
  browserRequirements: "Requires JavaScript",
  license: "https://www.apache.org/licenses/LICENSE-2.0",
  offers: { "@type": "Offer", price: 0, priceCurrency: "USD" },
  featureList: FEATURES.map((f) => `${f.title}. ${f.text}`),
};

export default function Page() {
  return (
    <div className={`landing ${archivo.variable}`}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ABOUT).replace(/</g, "\\u003c") }} />
      <Heat />
      <header className="landing-nav">
        <Link href="/" aria-label="TerraCharts home"><Logo /></Link>
        <nav className="landing-links">
          <a href={SOURCE}>GitHub</a>
          <Link href="/terminal" className="btn-primary landing-open">Open terminal</Link>
        </nav>
      </header>
      <main>
        <HeroStage>
          <Cool title className="landing-title">
            <h1>{TAGLINE}</h1>
            <p>Live charts, options and flow for crypto and stocks.</p>
            <Link href="/terminal" className="landing-cta">Open terminal</Link>
          </Cool>
        </HeroStage>

        {FEATURES.map((f) => (
          <section key={f.panel} className={`landing-feature landing-${f.side}`}>
            <Cool className="landing-copy">
              <h2>{f.title}</h2>
              <p>{f.text}</p>
            </Cool>
            <div className="landing-slot">
              <FeatureWindow panel={f.panel} side={f.side} params={"params" in f ? f.params : undefined} />
            </div>
          </section>
        ))}

        <section className="landing-venues">
          <Cool className="landing-copy">
            <h2>Seven exchanges, one screen</h2>
          </Cool>
          <ul>
            {VENUES.map(([id, name]) => (
              <li key={id}>
                {/* eslint-disable-next-line @next/next/no-img-element -- small static logo */}
                <img src={`/logos/venues/${id}.svg`} alt="" width={44} height={44} loading="lazy" />
                {name}
              </li>
            ))}
          </ul>
        </section>

        <section className="landing-source">
          <Cool className="landing-copy">
            <h2>Free and open source</h2>
            <p>Read the code, change it, or run your own copy.</p>
            <a href={SOURCE} className="landing-cta">View on GitHub</a>
          </Cool>
          <pre tabIndex={0} aria-label="Commands to run your own copy"><code>{`git clone ${SOURCE}\ncd TerraCharts\nnpm install\nnpm run dev`}</code></pre>
        </section>

        <section className="landing-end">
          <ThermalMark />
          <Cool className="landing-copy">
            <h2>It’s live right now</h2>
            <Link href="/terminal" className="landing-cta">Open terminal</Link>
          </Cool>
        </section>
      </main>
      <footer className="landing-foot">
        <span>TerraCharts shows market data. It is not financial advice.</span>
        <a href={SOURCE}>Source code, Apache 2.0</a>
      </footer>
    </div>
  );
}
