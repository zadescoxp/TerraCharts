import { Archivo } from "next/font/google";
import Link from "next/link";
import { CookieSettings } from "@/shell/Analytics";
import { GitHubMark } from "@/shell/GitHubMark";
import { Logo } from "@/shell/Logo";
import { SOURCE } from "@/shell/site";
import "./landing.css";

// The logo's typeface, for headlines only.
const archivo = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-archivo", display: "swap" });

/** The header and footer around every page except the terminal. */
export function Site({ children }: { children: React.ReactNode }) {
  return (
    <div className={`landing ${archivo.variable}`}>
      <header className="landing-nav">
        <Link href="/" aria-label="TerraCharts home"><Logo /></Link>
        <nav className="landing-links">
          <a href={SOURCE} className="landing-open landing-github"><GitHubMark size={16} />GitHub</a>
          <Link href="/terminal" className="btn-primary landing-open">Open terminal</Link>
        </nav>
      </header>
      {children}
      <footer className="landing-foot">
        <span>TerraCharts shows market data. It is not financial advice.</span>
        <nav aria-label="Footer">
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <CookieSettings />
          <a href={SOURCE}>Source code</a>
        </nav>
      </footer>
    </div>
  );
}
