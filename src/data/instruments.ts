"use client";

import { VENUES, type Instrument, type Venue } from "@/core/types";
import { useWorkspace } from "@/core/workspace";
import { useTickers } from "./live/tickers";

let loading: Promise<Instrument[]> | null = null;

async function loadVenue(venue: Venue) {
  const response = await fetch(`/api/instruments?venue=${venue}`);
  if (!response.ok) throw new Error(`${venue} catalog unavailable`);
  const list: Instrument[] = await response.json();
  useWorkspace.getState().putInstruments(list);
  return list;
}

/** Keep asking for a venue that was down at startup, so its markets appear without a reload. */
const retrying = new Set<Venue>();
function retryVenue(venue: Venue, attempt = 0) {
  if (attempt === 0 && retrying.has(venue)) return;
  retrying.add(venue);
  setTimeout(() => {
    loadVenue(venue).then(
      () => retrying.delete(venue),
      () => retryVenue(venue, attempt + 1),
    );
  }, Math.min(120_000, 5_000 * 2 ** attempt));
}

/** Load (once) the full futures/perp universe and cache it in the workspace store. */
export function loadInstruments(): Promise<Instrument[]> {
  if (!loading) {
    // Populate each venue as soon as it responds, even if another is offline.
    loading = Promise.allSettled(VENUES.map(loadVenue)).then((results) => {
      results.forEach((r, i) => r.status === "rejected" && retryVenue(VENUES[i]));
      const list = results.flatMap((r) => r.status === "fulfilled" ? r.value : []);
      if (!list.length) {
        loading = null;
        throw new Error("No instruments available");
      }
      return list;
    });
  }
  return loading;
}

export function useInstrument(id: string | undefined): Instrument | undefined {
  return useWorkspace((s) => (id ? s.instruments[id] : undefined));
}

/**
 * Rank instruments for a search query: exact base, then prefix, then name /
 * alias ("nvidia" → NVDA, "gold" → XAU/PAXG), then substring. Ties break on
 * 24h volume when tickers are loaded. `kind:`-style filters are not parsed here.
 */
export function searchInstruments(all: Instrument[], q: string, limit = 50): Instrument[] {
  const s = q.trim().toUpperCase();
  const vol = useTickers.getState().byId;
  const v = (i: Instrument) => vol[i.id]?.volume24h ?? 0;
  if (!s) {
    return all
      .filter((i) => i.kind === "perp" && ["BTC", "ETH", "SOL", "NVDA", "TSLA", "XAU"].includes(i.base))
      .sort((a, b) => v(b) - v(a))
      .slice(0, limit);
  }
  const lower = s.toLowerCase();
  const words = lower.split(/\s+/).filter(Boolean);
  const scored: [number, Instrument][] = [];
  for (const i of all) {
    let score = -1;
    const name = i.name?.toLowerCase() ?? "";
    if (i.base === s) score = 100;
    else if (i.base.startsWith(s)) score = 70;
    else if (i.venueSymbol.toUpperCase().startsWith(s)) score = 60;
    else if (name === lower || i.aliases?.includes(lower)) score = 90;
    else if (name.startsWith(lower) || i.aliases?.some((a) => a.startsWith(lower))) score = 55;
    else {
      // Multi-word: "nvda hyperliquid", "btc dec", "tsla bybit".
      const hay = `${i.base} ${i.venueSymbol} ${i.label} ${i.venue} ${i.kind} ${name} ${(i.aliases ?? []).join(" ")}`.toLowerCase();
      if (words.every((w) => hay.includes(w))) score = words.length > 1 && hay.includes(words[0]) && i.base.toLowerCase() === words[0] ? 80 : 30;
    }
    if (score < 0) continue;
    if (i.kind === "perp") score += 5;
    scored.push([score, i]);
  }
  return scored
    .sort((a, b) => b[0] - a[0] || v(b[1]) - v(a[1]))
    .slice(0, limit)
    .map((x) => x[1]);
}
