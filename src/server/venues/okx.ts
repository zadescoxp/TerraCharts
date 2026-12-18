import "server-only";
import { RestClient } from "okx-api";
import type { Candle, Instrument, Resolution, SeriesPoint } from "@/core/types";
import { assetClassOf, decimals, type VenueConnector } from "./types";

// Market data via Siebly's `okx-api` SDK (public endpoints, no keys).
const client = new RestClient();

const BAR: Record<Resolution, string> = {
  "1m": "1m", "3m": "3m", "5m": "5m", "15m": "15m", "30m": "30m",
  "1h": "1H", "2h": "2H", "4h": "4H", "6h": "6Hutc", "12h": "12Hutc", "1d": "1Dutc", "1w": "1Wutc",
};

/** OKX `instCategory` → asset class (1 is crypto). */
const OKX_CLASS: Record<string, Instrument["assetClass"]> = { "3": "us-stock", "4": "commodity", "5": "fx" };

export const okx: VenueConnector = {
  maxKlines: 100,

  async listInstruments() {
    const out: Instrument[] = [];
    for (const instType of ["SWAP", "FUTURES"] as const) {
      const list = (await client.getInstruments({ instType } as any)) as any[];
      for (const s of list) {
        if (s.state !== "live") continue;
        const linear = s.ctType === "linear";
        const [base, quote] = String(s.uly).split("-");
        const kind = instType === "SWAP" ? "perp" : "future";
        const tick = Number(s.tickSz);
        out.push({
          id: `okx:${kind}:${s.instId}`,
          venue: "okx",
          kind,
          venueSymbol: s.instId,
          base,
          quote: linear ? s.settleCcy : quote,
          assetClass: OKX_CLASS[s.instCategory] ?? assetClassOf(base),
          linear,
          expiry: kind === "future" ? Number(s.expTime) : undefined,
          tickSize: tick,
          stepSize: Number(s.lotSz) * Number(s.ctVal || 1),
          contractSize: Number(s.ctVal) * Number(s.ctMult || 1),
          pricePrecision: decimals(tick),
          label: kind === "perp" ? `${base}-PERP${linear ? "" : " (inv)"}` : s.instId,
        });
      }
    }
    return out;
  },

  fetchKlines(inst, res, endTime, limit) {
    return okxCandles(inst.venueSymbol, res, endTime, limit);
  },

  // ---- charting history (added by the charting workstream) ----

  async fetchOpenInterest(inst, res, endTime, limit) {
    const rows = (await client.getOpenInterestHistory({
      instId: inst.venueSymbol,
      period: OKX_STAT_PERIOD[res] ?? "1H",
      end: String(endTime - 1),
      limit: String(Math.min(limit, 100)),
    })) as any[];
    // [ts, oi (contracts), oiCcy (base), oiUsd]
    return rows.map((r): SeriesPoint => ({ time: Number(r[0]), value: Number(r[2]) })).reverse();
  },

  async fetchFunding(inst, endTime, limit) {
    if (inst.kind !== "perp") return [];
    const rows = (await client.getFundingRateHistory({
      instId: inst.venueSymbol,
      after: String(endTime),
      limit: String(Math.min(limit, 100)),
    } as any)) as any[];
    return rows.map((r): SeriesPoint => ({ time: Number(r.fundingTime), value: Number(r.realizedRate ?? r.fundingRate) })).reverse();
  },

  async fetchLongShortRatio(inst, res, endTime, limit) {
    const rows = (await client.getLongShortContractRatio({
      instId: inst.venueSymbol,
      period: OKX_STAT_PERIOD[res] ?? "1H",
      end: String(endTime - 1),
      limit: String(Math.min(limit, 100)),
    } as any)) as any[];
    return rows.map((r): SeriesPoint => ({ time: Number(r[0]), value: Number(r[1]) })).reverse();
  },

  async fetchIndexPrice(inst, res, endTime, limit) {
    const rows = (await client.getHistoricIndexCandles({
      instId: `${inst.base}-${inst.linear ? inst.quote : "USD"}`,
      bar: BAR[res],
      after: String(endTime),
      limit: String(Math.min(limit, 100)),
    } as any)) as any[];
    return rows.map((k): SeriesPoint => ({ time: Number(k[0]), value: Number(k[4]) })).reverse();
  },
};

const OKX_STAT_PERIOD: Partial<Record<Resolution, string>> = {
  "5m": "5m", "15m": "15m", "30m": "30m", "1h": "1H", "2h": "2H", "4h": "4H", "6h": "6H", "12h": "12H", "1d": "1D", "1w": "1W",
};

export async function okxCandles(symbol: string, res: Resolution, endTime: number, limit: number) {
  // history-candles serves deep history; `after` returns bars older than ts.
  const rows = (await client.getHistoricCandles({
    instId: symbol,
    bar: BAR[res],
    after: String(endTime),
    limit: String(Math.min(limit, 100)),
  } as any)) as any[];
  return rows
    .map(
      (k): Candle => ({
        time: Number(k[0]),
        open: Number(k[1]),
        high: Number(k[2]),
        low: Number(k[3]),
        close: Number(k[4]),
        volume: Number(k[6] ?? k[5]),
        turnover: Number(k[7] ?? 0),
      }),
    )
    .reverse();
}
