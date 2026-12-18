import "server-only";
import type { OptionQuote } from "@/core/types";
import { cached } from "@/server/db";
import { OPTION_VENUES, type OptionChainResponse, type OptionVenue, type UnderlyingInfo, type VenueStatus } from "@/options/types";
import { binanceBases, binanceChain } from "./binance";
import { bybitBases, bybitChain } from "./bybit";
import type { VenueChain } from "./common";
import { deribitBases, deribitChain } from "./deribit";
import { okxBases, okxChain } from "./okx";

const CHAIN: Record<OptionVenue, (base: string) => Promise<VenueChain>> = {
  deribit: deribitChain,
  bybit: bybitChain,
  okx: okxChain,
  binance: binanceChain,
};

const BASES: Record<OptionVenue, () => Promise<string[]>> = {
  deribit: deribitBases,
  bybit: bybitBases,
  okx: okxBases,
  binance: binanceBases,
};

/** Chain cache TTL: short, panels poll every ~10 s. */
export const CHAIN_TTL_MS = 8_000;

/** Collapse concurrent identical loads into one promise. */
const inflight = new Map<string, Promise<unknown>>();
function dedupe<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = inflight.get(key) as Promise<T> | undefined;
  if (hit) return hit;
  const p = load().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

interface CachedVenueChain extends VenueChain {
  asOf: number;
}

async function venueChain(venue: OptionVenue, base: string): Promise<CachedVenueChain> {
  const key = `opt:chain:${venue}:${base}`;
  return dedupe(key, () =>
    cached<CachedVenueChain>(key, CHAIN_TTL_MS, async () => ({ ...(await CHAIN[venue](base)), asOf: Date.now() })),
  );
}

export async function getUnderlyings(): Promise<UnderlyingInfo[]> {
  return dedupe("opt:underlyings", () =>
    cached("opt:underlyings", 60 * 60_000, async () => {
      const lists = await Promise.allSettled(OPTION_VENUES.map((v) => BASES[v]()));
      const by = new Map<string, OptionVenue[]>();
      lists.forEach((r, i) => {
        if (r.status !== "fulfilled") return;
        for (const b of r.value) by.set(b, [...(by.get(b) ?? []), OPTION_VENUES[i]]);
      });
      if (!by.size) throw new Error("no option venues reachable");
      const order = ["BTC", "ETH", "SOL", "XRP", "BNB", "DOGE"];
      return [...by.entries()]
        .map(([base, venues]) => ({ base, venues }))
        .sort((a, b) => {
          const ia = order.indexOf(a.base);
          const ib = order.indexOf(b.base);
          if (ia >= 0 || ib >= 0) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
          return b.venues.length - a.venues.length || a.base.localeCompare(b.base);
        });
    }),
  );
}

export function parseVenues(v: string | null): OptionVenue[] {
  if (!v) return [...OPTION_VENUES];
  const set = new Set(v.split(",").map((s) => s.trim().toLowerCase()));
  return OPTION_VENUES.filter((x) => set.has(x));
}

/**
 * Aggregated chain for one base across venues. A failing venue is reported
 * in `venues` and simply left out; the rest are served.
 */
export async function getChain(base: string, venues: OptionVenue[] = [...OPTION_VENUES]): Promise<OptionChainResponse> {
  base = base.toUpperCase();
  let supported: Set<OptionVenue> | null = null;
  try {
    const u = await getUnderlyings();
    supported = new Set(u.find((x) => x.base === base)?.venues ?? []);
  } catch {
    supported = null; // unknown: try every venue
  }
  const wanted = venues.filter((v) => !supported || supported.has(v));
  const results = await Promise.allSettled(wanted.map((v) => venueChain(v, base)));
  const quotes: OptionQuote[] = [];
  const status: Partial<Record<OptionVenue, VenueStatus>> = {};
  const indexes: number[] = [];
  results.forEach((r, i) => {
    const v = wanted[i];
    if (r.status === "fulfilled") {
      // A stale cache fallback must not enter new snapshots or best bid/ask comparisons.
      if (Date.now() - r.value.asOf > 60_000) {
        status[v] = { ok: false, count: 0, asOf: r.value.asOf, error: "Stale quotes" };
        return;
      }
      quotes.push(...r.value.quotes);
      status[v] = { ok: true, count: r.value.quotes.length, asOf: r.value.asOf };
      if (r.value.index) indexes.push(r.value.index);
    } else {
      status[v] = { ok: false, count: 0, error: String((r.reason as Error)?.message ?? r.reason).slice(0, 200) };
    }
  });
  indexes.sort((a, b) => a - b);
  const spot = indexes.length ? indexes[Math.floor(indexes.length / 2)] : nearestForward(quotes);
  return { base, quotes, venues: status, spot, timestamp: Date.now() };
}

function nearestForward(quotes: OptionQuote[]) {
  let best: OptionQuote | undefined;
  for (const q of quotes) if (!best || q.expiry < best.expiry) best = q;
  return best?.underlyingPrice ?? NaN;
}
