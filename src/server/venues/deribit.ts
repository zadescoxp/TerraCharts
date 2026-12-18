import "server-only";
import type { Candle, Instrument, Resolution } from "@/core/types";
import { decimals, type VenueConnector } from "./types";

// Deribit has no Siebly SDK; its public JSON-RPC over HTTPS needs no keys.
const BASE = "https://www.deribit.com/api/v2/public";
/** Same API, for trades older than the 24 h the main host keeps. Slower. */
export const DERIBIT_HISTORY = "https://history.deribit.com/api/v2/public";

export async function deribitGet<T>(method: string, params: Record<string, string | number | boolean>, host = BASE) {
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  const r = await fetch(`${host}/${method}?${qs}`, { cache: "no-store" });
  if (!r.ok) throw new Error(`deribit ${method} ${r.status}`);
  const j = (await r.json()) as { result: T };
  return j.result;
}

const RES: Record<Resolution, string> = {
  "1m": "1", "3m": "3", "5m": "5", "15m": "15", "30m": "30",
  "1h": "60", "2h": "120", "4h": "240", "6h": "360", "12h": "720", "1d": "1D", "1w": "1D",
};
const RES_MS: Record<Resolution, number> = {
  "1m": 6e4, "3m": 18e4, "5m": 3e5, "15m": 9e5, "30m": 18e5, "1h": 36e5, "2h": 72e5,
  "4h": 144e5, "6h": 216e5, "12h": 432e5, "1d": 864e5, "1w": 864e5,
};

export const deribit: VenueConnector = {
  maxKlines: 5000,

  async listInstruments() {
    const out: Instrument[] = [];
    for (const currency of ["BTC", "ETH", "USDC"]) {
      const list = await deribitGet<any[]>("get_instruments", { currency, kind: "future", expired: false });
      for (const s of list) {
        const isPerp = s.settlement_period === "perpetual";
        const tick = Number(s.tick_size);
        out.push({
          id: `deribit:${isPerp ? "perp" : "future"}:${s.instrument_name}`,
          venue: "deribit",
          kind: isPerp ? "perp" : "future",
          venueSymbol: s.instrument_name,
          base: s.base_currency,
          quote: s.quote_currency,
          assetClass: "crypto",
          linear: s.instrument_type === "linear",
          expiry: isPerp ? undefined : Number(s.expiration_timestamp),
          tickSize: tick,
          stepSize: Number(s.min_trade_amount),
          pricePrecision: decimals(tick),
          label: s.instrument_name,
        });
      }
    }
    return out;
  },

  async fetchKlines(inst, res, endTime, limit) {
    const start = endTime - RES_MS[res] * limit;
    const r = await deribitGet<any>("get_tradingview_chart_data", {
      instrument_name: inst.venueSymbol,
      resolution: RES[res],
      start_timestamp: start,
      end_timestamp: endTime - 1,
    });
    if (r.status !== "ok") return [];
    return (r.ticks as number[]).map(
      (t, i): Candle => ({
        time: t,
        open: r.open[i],
        high: r.high[i],
        low: r.low[i],
        close: r.close[i],
        volume: r.volume[i],
        turnover: r.cost?.[i],
      }),
    );
  },
};
