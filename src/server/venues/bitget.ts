import "server-only";
import { RestClientV2 } from "bitget-api";
import type { Candle, Instrument, MarketTicker, Resolution, SeriesPoint } from "@/core/types";
import { decimals, type VenueConnector } from "./types";
import { enrich } from "./catalog";

// Market data via Siebly's `bitget-api` SDK (public v2 mix endpoints, no keys).
// USDT-margined perps (incl. RWA stock perps, flagged isRwa) and USDC perps.
const client = new RestClientV2();

const PRODUCTS = ["USDT-FUTURES", "USDC-FUTURES"] as const;
const GRAN: Record<Resolution, string> = {
  "1m": "1m", "3m": "3m", "5m": "5m", "15m": "15m", "30m": "30m",
  "1h": "1H", "2h": "1H", "4h": "4H", "6h": "6H", "12h": "12H", "1d": "1D", "1w": "1W",
};

export const productOf = (inst: Instrument) => (inst.quote === "USDC" ? "USDC-FUTURES" : "USDT-FUTURES");

export const bitget: VenueConnector = {
  maxKlines: 200,

  async listInstruments() {
    const out: Instrument[] = [];
    for (const productType of PRODUCTS) {
      const r: any = await client.getFuturesContractConfig({ productType } as any);
      for (const s of r.data as any[]) {
        if (s.symbolStatus !== "normal" && s.symbolStatus !== "limit_open") continue;
        const isPerp = s.symbolType === "perpetual";
        const kind = isPerp ? "perp" : "future";
        const pricePlace = Number(s.pricePlace);
        const tick = Number((Number(s.priceEndStep || 1) * 10 ** -pricePlace).toFixed(pricePlace));
        const expiry = s.deliveryTime ? Number(s.deliveryTime) : undefined;
        out.push(
          enrich(
            {
              id: `bitget:${kind}:${s.symbol}`,
              venue: "bitget",
              kind,
              venueSymbol: s.symbol,
              base: s.baseCoin,
              quote: s.quoteCoin,
              assetClass: "crypto",
              linear: true,
              expiry: kind === "future" ? expiry : undefined,
              tickSize: tick,
              stepSize: Number(s.sizeMultiplier),
              pricePrecision: decimals(tick),
              label: s.symbol,
            },
            { category: s.isRwa === "YES" ? "rwa" : undefined },
          ),
        );
      }
    }
    return out;
  },

  async fetchKlines(inst, res, endTime, limit) {
    const r: any = await client.getFuturesHistoricCandles({
      symbol: inst.venueSymbol,
      productType: productOf(inst),
      granularity: GRAN[res],
      endTime: String(endTime - 1),
      limit: String(Math.min(limit, 200)),
    } as any);
    return (r.data as string[][]).map(
      (k): Candle => ({
        time: Number(k[0]),
        open: Number(k[1]),
        high: Number(k[2]),
        low: Number(k[3]),
        close: Number(k[4]),
        volume: Number(k[5]),
        turnover: Number(k[6]),
      }),
    );
  },

  async fetchFunding(inst, endTime, limit) {
    // Bitget pages by number, newest first; walk pages until endTime is covered.
    const out: SeriesPoint[] = [];
    for (let page = 1; page <= 5 && out.length < limit; page++) {
      const r: any = await client.getFuturesHistoricFundingRates({
        symbol: inst.venueSymbol,
        productType: productOf(inst),
        pageSize: "100",
        pageNo: String(page),
      } as any);
      const rows = (r.data as any[]).map((x): SeriesPoint => ({ time: Number(x.fundingTime), value: Number(x.fundingRate) }));
      out.push(...rows.filter((p) => p.time < endTime));
      if (rows.length < 100) break;
    }
    return out.sort((a, b) => a.time - b.time).slice(-limit);
  },
};

export async function bitgetTickers(): Promise<MarketTicker[]> {
  const out: MarketTicker[] = [];
  for (const productType of PRODUCTS) {
    const r: any = await client.getFuturesAllTickers({ productType } as any);
    for (const t of r.data as any[]) {
      const last = Number(t.lastPr);
      out.push({
        instrumentId: `bitget:perp:${t.symbol}`,
        last,
        mark: Number(t.markPrice),
        index: Number(t.indexPrice),
        change24h: Number(t.change24h),
        high24h: Number(t.high24h),
        low24h: Number(t.low24h),
        volume24h: Number(t.usdtVolume ?? t.quoteVolume),
        openInterest: Number(t.holdingAmount) * last,
        funding: Number(t.fundingRate),
        fundingIntervalH: 8,
        time: Number(t.ts),
      });
    }
  }
  return out;
}
