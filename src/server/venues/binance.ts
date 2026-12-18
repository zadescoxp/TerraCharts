import "server-only";
import { USDMClient } from "binance";
import type { Candle, Instrument, Resolution, SeriesPoint } from "@/core/types";
import { assetClassOf, decimals, type VenueConnector } from "./types";

// Market data via Siebly's `binance` SDK (public endpoints, no keys).
const client = new USDMClient({});

const OI_PERIODS: Partial<Record<Resolution, string>> = {
  "5m": "5m", "15m": "15m", "30m": "30m", "1h": "1h", "2h": "2h", "4h": "4h", "6h": "6h", "12h": "12h", "1d": "1d",
};

/** Binance `underlyingType` → asset class (EQUITY, KR_EQUITY, HK_EQUITY… are all stock perps). */
const BINANCE_CLASS: Record<string, Instrument["assetClass"]> = {
  EQUITY: "us-stock", KR_EQUITY: "us-stock", HK_EQUITY: "us-stock", CN_EQUITY: "us-stock", TW_EQUITY: "us-stock",
  COMMODITY: "commodity", FX: "fx",
};

export const binance: VenueConnector = {
  maxKlines: 1500,

  async listInstruments() {
    const info = await client.getExchangeInfo();
    const out: Instrument[] = [];
    for (const s of info.symbols as any[]) {
      if (s.status !== "TRADING") continue;
      // TradFi perps (stocks, commodities, FX) use contractType TRADIFI_PERPETUAL.
      const isPerp = s.contractType === "PERPETUAL" || s.contractType === "TRADIFI_PERPETUAL";
      const isFuture = s.contractType === "CURRENT_QUARTER" || s.contractType === "NEXT_QUARTER";
      if (!isPerp && !isFuture) continue;
      const pf = s.filters.find((f: any) => f.filterType === "PRICE_FILTER");
      const lf = s.filters.find((f: any) => f.filterType === "LOT_SIZE");
      const tick = Number(pf?.tickSize ?? 0.01);
      const base = String(s.baseAsset).replace(/^1000+/, "");
      const kind = isPerp ? "perp" : "future";
      out.push({
        id: `binance:${kind}:${s.symbol}`,
        venue: "binance",
        kind,
        venueSymbol: s.symbol,
        base,
        quote: s.quoteAsset,
        assetClass: BINANCE_CLASS[s.underlyingType] ?? assetClassOf(base),
        linear: true,
        expiry: isFuture ? Number(s.deliveryDate) : undefined,
        tickSize: tick,
        stepSize: Number(lf?.stepSize ?? 0.001),
        pricePrecision: decimals(tick),
        label: isPerp ? `${base}-PERP` : `${base} ${new Date(Number(s.deliveryDate)).toISOString().slice(0, 10)}`,
      });
    }
    return out;
  },

  async fetchKlines(inst, res, endTime, limit) {
    const rows = await client.getKlines({
      symbol: inst.venueSymbol,
      interval: res as any,
      endTime: endTime - 1,
      limit: Math.min(limit, 1500),
    });
    return rows.map(
      (k): Candle => ({
        time: Number(k[0]),
        open: Number(k[1]),
        high: Number(k[2]),
        low: Number(k[3]),
        close: Number(k[4]),
        volume: Number(k[5]),
        turnover: Number(k[7]),
      }),
    );
  },

  async fetchOpenInterest(inst, res, endTime, limit) {
    const period = OI_PERIODS[res] ?? "1h";
    // Binance keeps only the last 30 days of OI history.
    const rows = (await client.getOpenInterestStatistics({
      symbol: inst.venueSymbol,
      period: period as any,
      endTime: endTime - 1,
      limit: Math.min(limit, 500),
    } as any)) as any[];
    return rows.map((r): SeriesPoint => ({ time: Number(r.timestamp), value: Number(r.sumOpenInterestValue) }));
  },

  async fetchFunding(inst, endTime, limit) {
    const rows = (await client.getFundingRateHistory({
      symbol: inst.venueSymbol,
      endTime: endTime - 1,
      limit: Math.min(limit, 1000),
    } as any)) as any[];
    return rows.map((r): SeriesPoint => ({ time: Number(r.fundingTime), value: Number(r.fundingRate) }));
  },

  // ---- charting history (added by the charting workstream) ----

  async fetchLongShortRatio(inst, res, endTime, limit) {
    const rows = (await client.getGlobalLongShortAccountRatio({
      symbol: inst.venueSymbol,
      period: (OI_PERIODS[res] ?? "1h") as any,
      endTime: endTime - 1,
      limit: Math.min(limit, 500),
    } as any)) as any[];
    return rows.map((r): SeriesPoint => ({ time: Number(r.timestamp), value: Number(r.longShortRatio) }));
  },

  async fetchIndexPrice(inst, res, endTime, limit) {
    const rows = (await client.getIndexPriceKlines({
      pair: inst.venueSymbol.replace(/_\d+$/, ""),
      interval: res as any,
      endTime: endTime - 1,
      limit: Math.min(limit, 1500),
    } as any)) as any[];
    return rows.map((k): SeriesPoint => ({ time: Number(k[0]), value: Number(k[4]) }));
  },

  async fetchPremiumIndex(inst, res, endTime, limit) {
    const rows = (await client.getPremiumIndexKlines({
      symbol: inst.venueSymbol,
      interval: res as any,
      endTime: endTime - 1,
      limit: Math.min(limit, 1500),
    } as any)) as any[];
    return rows.map((k): SeriesPoint => ({ time: Number(k[0]), value: Number(k[4]) }));
  },

  async fetchTakerBuyVolume(inst, res, endTime, limit) {
    const rows = await client.getKlines({
      symbol: inst.venueSymbol,
      interval: res as any,
      endTime: endTime - 1,
      limit: Math.min(limit, 1500),
    });
    return rows.map((k): SeriesPoint => ({ time: Number(k[0]), value: Number(k[9]) }));
  },
};
