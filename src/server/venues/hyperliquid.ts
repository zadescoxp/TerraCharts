import "server-only";
import { RestClient } from "@siebly/hyperliquid-api";
import type { Candle, Instrument, MarketTicker, Resolution, SeriesPoint } from "@/core/types";
import { decimals, type VenueConnector } from "./types";
import { enrich } from "./catalog";

// Market data via Siebly's `@siebly/hyperliquid-api` SDK (public info endpoint, no keys).
// Covers the main perp dex and every HIP-3 builder-deployed dex (xyz, flx, km, …),
// where most US stock, index and commodity perps live. Coin names keep the dex
// prefix ("xyz:TSLA"), which is what the info and WS APIs expect.
// Approach adapted from order-flow-tracker's lib/adapters/hyperliquid.ts (same author).
const client = new RestClient({});

const INTERVAL: Record<Resolution, string> = {
  "1m": "1m", "3m": "3m", "5m": "5m", "15m": "15m", "30m": "30m",
  "1h": "1h", "2h": "2h", "4h": "4h", "6h": "4h", "12h": "12h", "1d": "1d", "1w": "1w",
};
const RES_MS: Record<Resolution, number> = {
  "1m": 6e4, "3m": 18e4, "5m": 3e5, "15m": 9e5, "30m": 18e5, "1h": 36e5, "2h": 72e5,
  "4h": 144e5, "6h": 144e5, "12h": 432e5, "1d": 864e5, "1w": 6048e5,
};

/** Hyperliquid prices carry up to (6 - szDecimals) decimals and 5 significant figures. */
function tickFor(px: number, szDecimals: number) {
  const maxDec = Math.max(0, 6 - szDecimals);
  const sig = px > 0 ? Math.max(0, 5 - Math.floor(Math.log10(px)) - 1) : maxDec;
  const d = Math.min(maxDec, sig);
  return Number((10 ** -d).toFixed(d));
}

async function dexes(): Promise<string[]> {
  const list = await client.getPerpDexs();
  return list.map((d) => (d ? (d as { name: string }).name : ""));
}

async function categories(): Promise<Map<string, string>> {
  try {
    const rows = (await client.getPerpCategories()) as unknown as [string, string][];
    return new Map(rows);
  } catch {
    return new Map();
  }
}

/** One metaAndAssetCtxs call per dex; used by both the instrument list and tickers. */
async function contexts() {
  const names = await dexes();
  const all = await Promise.allSettled(
    names.map(async (dex) => {
      const [meta, ctxs] = (await client.getPerpAssetContexts(dex ? { dex } : undefined)) as any;
      return { dex, meta, ctxs: ctxs as any[] };
    }),
  );
  return all.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
}

export const hyperliquid: VenueConnector = {
  maxKlines: 5000,

  async listInstruments() {
    const [ctxs, cats] = await Promise.all([contexts(), categories()]);
    const out: Instrument[] = [];
    for (const { dex, meta, ctxs: assetCtxs } of ctxs) {
      (meta.universe as any[]).forEach((u, i) => {
        if (u.isDelisted) return;
        const name: string = u.name;
        const coin = name.includes(":") ? name.split(":")[1] : name;
        const px = Number(assetCtxs[i]?.markPx ?? 0);
        const tick = tickFor(px, u.szDecimals);
        const inst: Instrument = {
          id: `hyperliquid:perp:${name}`,
          venue: "hyperliquid",
          kind: "perp",
          venueSymbol: name,
          base: coin,
          quote: dex ? "USD" : "USDC",
          assetClass: "crypto",
          linear: true,
          tickSize: tick,
          stepSize: Number((10 ** -u.szDecimals).toFixed(u.szDecimals)),
          pricePrecision: decimals(tick),
          label: name,
          dex: dex || undefined,
        };
        out.push(enrich(inst, { category: cats.get(name) ?? (dex ? undefined : "crypto") }));
      });
    }
    return out;
  },

  async fetchKlines(inst, res, endTime, limit) {
    const step = RES_MS[res];
    const rows = (await client.getCandles({
      coin: inst.venueSymbol,
      interval: INTERVAL[res] as any,
      startTime: endTime - step * Math.min(limit, 5000),
      endTime: endTime - 1,
    })) as any[];
    return rows.map(
      (k): Candle => ({
        time: Number(k.t),
        open: Number(k.o),
        high: Number(k.h),
        low: Number(k.l),
        close: Number(k.c),
        volume: Number(k.v),
        turnover: Number(k.v) * Number(k.c),
      }),
    );
  },

  async fetchFunding(inst, endTime, limit) {
    // Hourly funding; 500 rows per call.
    const rows = (await client.getFundingHistory({
      coin: inst.venueSymbol,
      startTime: endTime - 3_600_000 * Math.min(limit, 500),
      endTime: endTime - 1,
    })) as any[];
    return rows.map((r): SeriesPoint => ({ time: Math.floor(Number(r.time) / 1000) * 1000, value: Number(r.fundingRate) }));
  },
};

/** Tickers for every Hyperliquid perp, all dexes. */
export async function hyperliquidTickers(): Promise<MarketTicker[]> {
  const now = Date.now();
  const hour = 3_600_000;
  const out: MarketTicker[] = [];
  for (const { meta, ctxs } of await contexts()) {
    (meta.universe as any[]).forEach((u, i) => {
      const c = ctxs[i];
      if (!c || u.isDelisted) return;
      const mark = Number(c.markPx);
      const last = Number(c.midPx ?? c.markPx);
      const prev = Number(c.prevDayPx);
      out.push({
        instrumentId: `hyperliquid:perp:${u.name}`,
        last,
        mark,
        index: Number(c.oraclePx),
        change24h: prev ? last / prev - 1 : undefined,
        volume24h: Number(c.dayNtlVlm),
        openInterest: Number(c.openInterest) * mark,
        funding: Number(c.funding),
        fundingIntervalH: 1,
        nextFundingTime: Math.floor(now / hour) * hour + hour,
        time: now,
      });
    });
  }
  return out;
}
