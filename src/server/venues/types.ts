import type { Candle, Instrument, Resolution, SeriesPoint } from "@/core/types";

/**
 * A server-side venue connector. Each one lists its futures/perp instruments
 * and serves history for backfill. Options connectors live in
 * `src/server/options/` and have their own interface.
 */
export interface VenueConnector {
  listInstruments(): Promise<Instrument[]>;
  /** Up to `limit` bars with open time < `endTime`, oldest first. */
  fetchKlines(inst: Instrument, res: Resolution, endTime: number, limit: number): Promise<Candle[]>;
  /** Optional history for derivatives series. */
  fetchOpenInterest?(inst: Instrument, res: Resolution, endTime: number, limit: number): Promise<SeriesPoint[]>;
  fetchFunding?(inst: Instrument, endTime: number, limit: number): Promise<SeriesPoint[]>;
  /** Charting history (optional): global long/short account ratio, points with time < endTime. */
  fetchLongShortRatio?(inst: Instrument, res: Resolution, endTime: number, limit: number): Promise<SeriesPoint[]>;
  /** Charting history (optional): index price closes per bar. */
  fetchIndexPrice?(inst: Instrument, res: Resolution, endTime: number, limit: number): Promise<SeriesPoint[]>;
  /** Charting history (optional): premium index closes per bar (decimal, 0.0001 = 0.01%). */
  fetchPremiumIndex?(inst: Instrument, res: Resolution, endTime: number, limit: number): Promise<SeriesPoint[]>;
  /** Charting history (optional): taker buy base volume per bar (for CVD). */
  fetchTakerBuyVolume?(inst: Instrument, res: Resolution, endTime: number, limit: number): Promise<SeriesPoint[]>;
  /** Max bars per request the venue allows. */
  maxKlines: number;
}

export function decimals(step: number) {
  if (!isFinite(step) || step <= 0) return 2;
  const s = step.toString();
  if (s.includes("e-")) return Number(s.split("e-")[1]);
  const i = s.indexOf(".");
  return i < 0 ? 0 : s.length - i - 1;
}

/** Heuristic for US stock / ETF perps listed on crypto venues. Extended by the markets workstream. */
export const US_STOCK_BASES = new Set([
  "AAPL", "MSFT", "NVDA", "TSLA", "AMZN", "GOOGL", "META", "NFLX", "AMD", "COIN", "MSTR",
  "HOOD", "PLTR", "INTC", "SPY", "QQQ", "CRCL", "ORCL", "AVGO", "BABA", "MU", "TQQQ",
]);

export const COMMODITY_BASES = new Set(["XAU", "XAG", "PAXG", "XAUT", "GOLD", "SILVER", "WTI", "BRENT"]);

export function assetClassOf(base: string) {
  if (US_STOCK_BASES.has(base)) return "us-stock" as const;
  if (COMMODITY_BASES.has(base)) return "commodity" as const;
  return "crypto" as const;
}
