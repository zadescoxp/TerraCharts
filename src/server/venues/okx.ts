import "server-only";
import { RestClient } from "okx-api";
import type { Candle, Instrument, Resolution } from "@/core/types";
import { assetClassOf, decimals, type VenueConnector } from "./types";

// Market data via Siebly's `okx-api` SDK (public endpoints, no keys).
const client = new RestClient();

const BAR: Record<Resolution, string> = {
  "1m": "1m", "3m": "3m", "5m": "5m", "15m": "15m", "30m": "30m",
  "1h": "1H", "2h": "2H", "4h": "4H", "6h": "6Hutc", "12h": "12Hutc", "1d": "1Dutc", "1w": "1Wutc",
};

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
          assetClass: assetClassOf(base),
          linear,
          expiry: kind === "future" ? Number(s.expTime) : undefined,
          tickSize: tick,
          stepSize: Number(s.lotSz) * Number(s.ctVal || 1),
          pricePrecision: decimals(tick),
          label: kind === "perp" ? `${base}-PERP${linear ? "" : " (inv)"}` : s.instId,
        });
      }
    }
    return out;
  },

  async fetchKlines(inst, res, endTime, limit) {
    // history-candles serves deep history; `after` returns bars older than ts.
    const rows = (await client.getHistoricCandles({
      instId: inst.venueSymbol,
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
  },
};
