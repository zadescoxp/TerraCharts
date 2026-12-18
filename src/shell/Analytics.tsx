"use client";

import Link from "next/link";
import Script from "next/script";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { GA_ID, askAgain, forget, setConsent, useAsking, useConsent } from "./consent";

/**
 * Google Analytics. Nothing is loaded from Google until the visitor allows it,
 * and it is never used for ads.
 */
export function Analytics() {
  const consent = useConsent();
  // The script cannot be unloaded, so this switch stops it. It must be set before Google's script runs.
  useEffect(() => {
    if (!GA_ID || !consent) return;
    (window as unknown as Record<string, unknown>)[`ga-disable-${GA_ID}`] = consent !== "yes";
    if (consent !== "yes") forget();
  }, [consent]);
  if (!GA_ID) return null;
  return (
    <>
      {consent === "yes" && (
        <>
          <Script id="analytics" strategy="afterInteractive">{`
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag("consent", "default", { ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", analytics_storage: "granted" });
            gtag("js", new Date());
            gtag("config", "${GA_ID}", { allow_google_signals: false });
          `}</Script>
          <Script src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`} strategy="afterInteractive" />
        </>
      )}
      <CookieNotice />
    </>
  );
}

function CookieNotice() {
  const asking = useAsking();
  const inTerminal = usePathname() === "/terminal"; // its phone bar is at the bottom
  if (!asking) return null;
  const button = "h-9 flex-1 rounded-lg border border-line-strong bg-white/5 text-[13px] font-semibold hover:bg-white/10 phone:h-11";
  return (
    <section
      aria-label="Cookies"
      className={`fixed bottom-10 left-4 z-[95] w-[360px] sheet p-4 phone:right-4 phone:w-auto ${inTerminal ? "phone:bottom-20" : "phone:bottom-4"}`}
    >
      <h2 className="text-[14px] font-semibold">Allow analytics cookies?</h2>
      <p className="mt-1 text-[13px] leading-relaxed text-muted">
        They show us which pages people use. No ads. Sign-in cookies are always on.{" "}
        <Link href="/privacy#cookies" className="text-text underline underline-offset-2">Privacy policy</Link>
      </p>
      <div className="mt-3 flex gap-2">
        <button className={button} onClick={() => setConsent(false)}>Decline</button>
        <button className={button} onClick={() => setConsent(true)}>Allow</button>
      </div>
    </section>
  );
}

/** Opens the question again. Absent when the site has no analytics. */
export function CookieSettings({ className }: { className?: string }) {
  return GA_ID ? <button className={className} onClick={askAgain}>Cookie settings</button> : null;
}
