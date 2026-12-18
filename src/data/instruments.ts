"use client";

import type { Instrument } from "@/core/types";
import { useWorkspace } from "@/core/workspace";

let loading: Promise<Instrument[]> | null = null;

/** Load (once) the full futures/perp universe and cache it in the workspace store. */
export function loadInstruments(): Promise<Instrument[]> {
  if (!loading) {
    loading = fetch("/api/instruments")
      .then((r) => r.json() as Promise<Instrument[]>)
      .then((list) => {
        useWorkspace.getState().putInstruments(list);
        return list;
      })
      .catch((e) => {
        loading = null;
        throw e;
      });
  }
  return loading;
}

export function useInstrument(id: string | undefined): Instrument | undefined {
  return useWorkspace((s) => (id ? s.instruments[id] : undefined));
}

/** Rank instruments for a search query: exact base, then prefix, then substring. */
export function searchInstruments(all: Instrument[], q: string, limit = 50): Instrument[] {
  const s = q.trim().toUpperCase();
  if (!s) return all.filter((i) => i.kind === "perp" && ["BTC", "ETH", "SOL"].includes(i.base)).slice(0, limit);
  const scored: [number, Instrument][] = [];
  for (const i of all) {
    const hay = `${i.base} ${i.venueSymbol} ${i.label} ${i.venue}`.toUpperCase();
    let score = -1;
    if (i.base === s) score = 100;
    else if (i.base.startsWith(s)) score = 70;
    else if (i.venueSymbol.toUpperCase().startsWith(s)) score = 60;
    else if (hay.includes(s)) score = 30;
    if (score < 0) continue;
    if (i.kind === "perp") score += 5;
    if (i.venue === "binance") score += 2;
    scored.push([score, i]);
  }
  return scored.sort((a, b) => b[0] - a[0]).slice(0, limit).map((x) => x[1]);
}
