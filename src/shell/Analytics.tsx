import Script from "next/script";

const ID = process.env.NEXT_PUBLIC_GA_ID;

/** Where cookies need a yes first: the EU, EEA, UK and Switzerland. */
const ASK_FIRST = "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO GB CH".split(" ");

/**
 * Google Analytics, only when the build is given an ID (deploy/.env). No ads
 * anywhere, and no cookies in the places above, since there is no consent banner.
 */
export function Analytics() {
  if (!ID || !/^G-[A-Z0-9]+$/.test(ID)) return null;
  return (
    <>
      <Script id="analytics" strategy="afterInteractive">{`
        window.dataLayer = window.dataLayer || [];
        function gtag(){dataLayer.push(arguments);}
        gtag("consent", "default", { ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", analytics_storage: "granted" });
        gtag("consent", "default", { analytics_storage: "denied", region: ${JSON.stringify(ASK_FIRST)} });
        gtag("js", new Date());
        gtag("config", "${ID}", { allow_google_signals: false });
      `}</Script>
      <Script src={`https://www.googletagmanager.com/gtag/js?id=${ID}`} strategy="afterInteractive" />
    </>
  );
}
