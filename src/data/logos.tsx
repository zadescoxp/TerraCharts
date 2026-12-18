"use client";

/* eslint-disable @next/next/no-img-element -- small static logos from /public/logos */
import { useState } from "react";
import type { Instrument, Venue } from "@/core/types";

/**
 * Asset logo (coin or stock) with a monogram fallback, and venue logos.
 * Logos are bundled under /public/logos (scripts/fetch-logos.mjs collects them).
 * They are trademarks of their owners, shown only to identify the instrument.
 */

function tint(t: string, stock: boolean) {
  let h = 0;
  for (const ch of t) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return stock ? `hsl(${h} 30% 34%)` : `hsl(${h} 50% 38%)`;
}

export function AssetLogo({ inst, base, size = 18 }: { inst?: Pick<Instrument, "base" | "logo" | "assetClass">; base?: string; size?: number }) {
  const [broken, setBroken] = useState(false);
  const b = inst?.base ?? base ?? "?";
  const src = inst?.logo;
  if (src && !broken) {
    return (
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        onError={() => setBroken(true)}
        className={`shrink-0 ${inst?.assetClass !== "us-stock" ? "rounded-full" : src.startsWith("/logos/stocks/") ? "rounded-[4px] bg-white" : "rounded-[4px]"}`}
        style={{ width: size, height: size }}
      />
    );
  }
  const stock = inst?.assetClass === "us-stock";
  const label = b.slice(0, b.length > 3 ? 3 : b.length);
  return (
    <span
      aria-hidden
      className={`inline-flex shrink-0 items-center justify-center font-semibold text-white/90 ${stock ? "rounded-[4px]" : "rounded-full"}`}
      style={{ width: size, height: size, fontSize: Math.max(7, size * (label.length > 2 ? 0.34 : 0.42)), background: tint(b, stock), letterSpacing: "-0.02em" }}
    >
      {label}
    </span>
  );
}

export const VENUE_LABEL: Record<Venue, string> = {
  binance: "Binance", bybit: "Bybit", okx: "OKX", deribit: "Deribit", hyperliquid: "Hyperliquid", bitget: "Bitget", gate: "Gate",
};

export function VenueLogo({ venue, size = 14 }: { venue: Venue; size?: number }) {
  return <img src={`/logos/venues/${venue}.svg`} alt={VENUE_LABEL[venue]} title={VENUE_LABEL[venue]} width={size} height={size} className="shrink-0 rounded-[3px]" />;
}
