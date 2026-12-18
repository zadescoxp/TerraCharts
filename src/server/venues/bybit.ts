import "server-only";
import { RestClientV5 } from "bybit-api";
import type { Candle, Instrument, Resolution, SeriesPoint } from "@/core/types";
import { assetClassOf, decimals, type VenueConnector } from "./types";

// Market data via Siebly's `bybit-api` SDK (public endpoints, no keys).
const client = new RestClientV5({});

const INTERVAL: Record<Resolution, string> = {
  "1m": "1", "3m": "3", "5m": "5", "15m": "15", "30m": "30",
  "1h": "60", "2h": "120", "4h": "240", "6h": "360", "12h": "720", "1d": "D", "1w": "W",
};
const OI_INTERVAL: Partial<Record<Resolution, string>> = {
  "5m": "5min", "15m": "15min", "30m": "30min", "1h": "1h", "4h": "4h", "1d": "1d",
};

/** Bybit `symbolType` → asset class. Everything else it lists is a coin. */
const BYBIT_CLASS: Record<string, Instrument["assetClass"]> = {
  stock: "us-stock", ETF: "us-stock", commodity: "commodity", forex: "fx",
};

export const bybit: VenueConnector = {
  maxKlines: 1000,

  async listInstruments() {
    const out: Instrument[] = [];
    let cursor: string | undefined;
    do {
      const r: any = await client.getInstrumentsInfo({ category: "linear", limit: 1000, cursor } as any);
      for (const s of r.result.list as any[]) {
        if (s.status !== "Trading") continue;
        const isPerp = s.contractType === "LinearPerpetual";
        const isFuture = s.contractType === "LinearFutures";
        if (!isPerp && !isFuture) continue;
        const tick = Number(s.priceFilter.tickSize);
        const base = String(s.baseCoin).replace(/^1000+/, "");
        const kind = isPerp ? "perp" : "future";
        out.push({
          id: `bybit:${kind}:${s.symbol}`,
          venue: "bybit",
          kind,
          venueSymbol: s.symbol,
          base,
          quote: s.settleCoin,
          assetClass: BYBIT_CLASS[s.symbolType] ?? assetClassOf(base),
          linear: true,
          expiry: isFuture ? Number(s.deliveryTime) : undefined,
          tickSize: tick,
          stepSize: Number(s.lotSizeFilter.qtyStep),
          pricePrecision: decimals(tick),
          label: isPerp ? `${base}-PERP` : `${s.symbol}`,
        });
      }
      cursor = r.result.nextPageCursor || undefined;
    } while (cursor);
    return out;
  },

  async fetchKlines(inst, res, endTime, limit) {
    const r: any = await client.getKline({
      category: "linear",
      symbol: inst.venueSymbol,
      interval: INTERVAL[res] as any,
      end: endTime - 1,
      limit: Math.min(limit, 1000),
    });
    return (r.result.list as string[][])
      .map(
        (k): Candle => ({
          time: Number(k[0]),
          open: Number(k[1]),
          high: Number(k[2]),
          low: Number(k[3]),
          close: Number(k[4]),
          volume: Number(k[5]),
          turnover: Number(k[6]),
        }),
      )
      .reverse();
  },

  async fetchOpenInterest(inst, res, endTime, limit) {
    const r: any = await client.getOpenInterest({
      category: "linear",
      symbol: inst.venueSymbol,
      intervalTime: (OI_INTERVAL[res] ?? "1h") as any,
      endTime: endTime - 1,
      limit: Math.min(limit, 200),
    });
    return (r.result.list as any[])
      .map((x): SeriesPoint => ({ time: Number(x.timestamp), value: Number(x.openInterest) }))
      .reverse();
  },

  async fetchFunding(inst, endTime, limit) {
    const r: any = await client.getFundingRateHistory({
      category: "linear",
      symbol: inst.venueSymbol,
      endTime: endTime - 1,
      limit: Math.min(limit, 200),
    });
    return (r.result.list as any[])
      .map((x): SeriesPoint => ({ time: Number(x.fundingRateTimestamp), value: Number(x.fundingRate) }))
      .reverse();
  },

  // ---- charting history (added by the charting workstream) ----

  async fetchLongShortRatio(inst, res, endTime, limit) {
    const r: any = await client.getLongShortRatio({
      category: "linear",
      symbol: inst.venueSymbol,
      period: (OI_INTERVAL[res] ?? "1h") as any,
      endTime: String(endTime - 1),
      limit: Math.min(limit, 500),
    } as any);
    return (r.result.list as any[])
      .map((x): SeriesPoint => ({ time: Number(x.timestamp), value: Number(x.buyRatio) / Math.max(1e-9, Number(x.sellRatio)) }))
      .reverse();
  },

  async fetchIndexPrice(inst, res, endTime, limit) {
    const r: any = await client.getIndexPriceKline({
      category: "linear",
      symbol: inst.venueSymbol,
      interval: INTERVAL[res] as any,
      end: endTime - 1,
      limit: Math.min(limit, 1000),
    });
    return (r.result.list as string[][]).map((k): SeriesPoint => ({ time: Number(k[0]), value: Number(k[4]) })).reverse();
  },

  async fetchPremiumIndex(inst, res, endTime, limit) {
    const r: any = await client.getPremiumIndexPriceKline({
      category: "linear",
      symbol: inst.venueSymbol,
      interval: INTERVAL[res] as any,
      end: endTime - 1,
      limit: Math.min(limit, 1000),
    });
    return (r.result.list as string[][]).map((k): SeriesPoint => ({ time: Number(k[0]), value: Number(k[4]) })).reverse();
  },
};
