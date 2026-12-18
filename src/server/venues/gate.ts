import "server-only";
import { RestClient } from "gateio-api";
import { RESOLUTION_MS, type Candle, type Instrument, type MarketTicker, type Resolution, type SeriesPoint } from "@/core/types";
import { decimals, type VenueConnector } from "./types";
import { enrich } from "./catalog";

// Market data via Siebly's `gateio-api` SDK (public futures endpoints, no keys).
// USDT perpetuals (contract_type tags stocks / commodities) and USDT delivery futures.
// Sizes are in contracts; `quanto_multiplier` converts to base units.
const client = new RestClient();

const INTERVAL: Record<Resolution, string> = {
  "1m": "1m", "3m": "1m", "5m": "5m", "15m": "15m", "30m": "30m",
  "1h": "1h", "2h": "1h", "4h": "4h", "6h": "4h", "12h": "8h", "1d": "1d", "1w": "7d",
};
const OI_INTERVAL: Partial<Record<Resolution, string>> = {
  "5m": "5m", "15m": "15m", "30m": "30m", "1h": "1h", "4h": "4h", "1d": "1d",
};
/** The resolution Gate actually serves for a requested OI resolution. */
const OI_RES: Partial<Record<Resolution, Resolution>> = { "5m": "5m", "15m": "15m", "30m": "30m", "1h": "1h", "4h": "4h", "1d": "1d" };

export const gate: VenueConnector = {
  maxKlines: 1000,

  async listInstruments() {
    const out: Instrument[] = [];
    const perps = (await client.getFuturesContracts({ settle: "usdt" } as any)) as any[];
    for (const s of perps) {
      if (s.in_delisting || (s.status && s.status !== "trading")) continue;
      const tick = Number(s.order_price_round);
      const mult = Number(s.quanto_multiplier || 1);
      const [base, quote] = String(s.name).split("_");
      out.push(
        enrich(
          {
            id: `gate:perp:${s.name}`,
            venue: "gate",
            kind: "perp",
            venueSymbol: s.name,
            base,
            quote,
            assetClass: "crypto",
            linear: true,
            tickSize: tick,
            stepSize: mult,
            contractSize: mult,
            pricePrecision: decimals(tick),
            label: s.name,
          },
          { category: s.contract_type || undefined },
        ),
      );
    }
    try {
      const dated = (await client.getAllDeliveryContracts({ settle: "usdt" } as any)) as any[];
      for (const s of dated) {
        if (s.in_delisting) continue;
        const tick = Number(s.order_price_round);
        const [base, quote] = String(s.name).split("_");
        const mult = Number(s.quanto_multiplier || 1);
        out.push(
          enrich({
            id: `gate:future:${s.name}`,
            venue: "gate",
            kind: "future",
            venueSymbol: s.name,
            base,
            quote,
            assetClass: "crypto",
            linear: true,
            expiry: Number(s.expire_time) * 1000,
            tickSize: tick,
            stepSize: mult,
            contractSize: mult,
            pricePrecision: decimals(tick),
            label: s.name,
          }),
        );
      }
    } catch {
      /* delivery list is optional */
    }
    return out;
  },

  async fetchKlines(inst, res, endTime, limit) {
    if (inst.kind === "future") {
      const rows = (await client.getDeliveryCandles({
        settle: "usdt",
        contract: inst.venueSymbol,
        interval: INTERVAL[res],
        to: Math.floor((endTime - 1) / 1000),
        limit: Math.min(limit, 1000),
      } as any)) as any[];
      return rows.map(gateCandle(inst)).filter((c) => c.time < endTime);
    }
    const rows = (await client.getFuturesCandles({
      settle: "usdt",
      contract: inst.venueSymbol,
      interval: INTERVAL[res],
      to: Math.floor((endTime - 1) / 1000),
      limit: Math.min(limit, 1000),
    } as any)) as any[];
    return rows.map(gateCandle(inst)).filter((c) => c.time < endTime);
  },

  async fetchOpenInterest(inst, res, endTime, limit) {
    const rows = (await client.getFuturesStats({
      settle: "usdt",
      contract: inst.venueSymbol,
      interval: OI_INTERVAL[res] ?? "1h",
      // Gate returns `limit` points forward from `from`: anchor the window so it ends at endTime.
      from: Math.floor((endTime - RESOLUTION_MS[OI_RES[res] ?? "1h"] * Math.min(limit, 100)) / 1000),
      limit: Math.min(limit, 100),
    } as any)) as any[];
    return rows
      .map((r): SeriesPoint => ({ time: Number(r.time) * 1000, value: Number(r.open_interest_usd) }))
      .filter((p) => p.time < endTime);
  },

  async fetchFunding(inst, endTime, limit) {
    const rows = (await client.getFundingRates({
      settle: "usdt",
      contract: inst.venueSymbol,
      limit: Math.min(limit, 1000),
      to: Math.floor((endTime - 1) / 1000),
    } as any)) as any[];
    return rows.map((r): SeriesPoint => ({ time: Number(r.t) * 1000, value: Number(r.r) })).sort((a, b) => a.time - b.time);
  },
};

function gateCandle(inst: Instrument) {
  const mult = inst.contractSize ?? 1;
  return (k: any): Candle => ({
    time: Number(k.t) * 1000,
    open: Number(k.o),
    high: Number(k.h),
    low: Number(k.l),
    close: Number(k.c),
    volume: Number(k.v) * mult,
    turnover: Number(k.sum ?? 0),
  });
}

export async function gateTickers(): Promise<MarketTicker[]> {
  const rows = (await client.getFuturesTickers({ settle: "usdt" } as any)) as any[];
  return rows.map((t): MarketTicker => {
    const last = Number(t.last);
    const mult = Number(t.quanto_multiplier || 1);
    return {
      instrumentId: `gate:perp:${t.contract}`,
      last,
      mark: Number(t.mark_price),
      index: Number(t.index_price),
      change24h: Number(t.change_percentage) / 100,
      high24h: Number(t.high_24h),
      low24h: Number(t.low_24h),
      volume24h: Number(t.volume_24h_quote ?? t.volume_24h_settle),
      openInterest: Number(t.total_size) * mult * last,
      funding: Number(t.funding_rate),
      fundingIntervalH: 8,
      time: Date.now(),
    };
  });
}
