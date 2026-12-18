import "server-only";
import { RESOLUTION_MS, type BackfillResponse, type Candle, type Resolution, type SeriesPoint } from "@/core/types";
import { cached, db } from "@/server/db";
import { backfillKlines } from "@/server/backfill/klines";
import { okxCandles } from "@/server/venues/okx";
import { DERIBIT_HISTORY, deribitGet } from "@/server/venues/deribit";
import type { MetricKey } from "@/options/analytics";
import type { OptionTrade, OptionTradesResponse } from "@/options/types";
import { getJson } from "./common";
import { bybitTradeHistory } from "./bybitTrades";
import { bybitHistoricalVol, bybitOptionTrades } from "./bybit";
import { deribitCurrency, normaliseDeribitTrade, type DeribitTrade } from "@/options/deribit";

/* ------------------------------------------------------------------ */
/* Candle read-through cache (DVOL, per-option OHLC)                   */
/* ------------------------------------------------------------------ */

type PageFn = (end: number, limit: number) => Promise<Candle[]>;

/**
 * Serve `limit` bars ending before `end` for a synthetic instrument key,
 * reading closed bars from the SQLite `candles` table and paging the venue
 * (newest → oldest) for whatever is missing.
 */
async function readThroughCandles(
  key: string,
  res: Resolution,
  endTime: number,
  limit: number,
  pageMax: number,
  page: PageFn,
  source: BackfillResponse<Candle>["source"],
): Promise<BackfillResponse<Candle>> {
  const step = RESOLUTION_MS[res];
  const now = Date.now();
  const closedThrough = now - step;
  const end = Math.min(endTime, now + 1);
  const start = end - step * limit;
  const rows = db()
    .prepare(
      `SELECT time, open, high, low, close, volume FROM candles
       WHERE instrument = ? AND res = ? AND time >= ? AND time < ? AND time <= ? ORDER BY time`,
    )
    .all(key, res, start, end, closedThrough) as Candle[];
  if (rows.length === limit && rows.every((c, i) => i === 0 || c.time - rows[i - 1].time === step)) {
    return { instrumentId: key, resolution: res, data: rows, hasMore: true, source: "cache" };
  }
  const out: Candle[] = [];
  let cursor = end;
  for (let guard = 0; out.length < limit && guard < 64; guard++) {
    const batch = await page(cursor, Math.min(pageMax, limit - out.length));
    const older = batch.filter((c) => c.time < cursor).sort((a, b) => a.time - b.time);
    if (!older.length) break;
    out.unshift(...older);
    cursor = older[0].time;
  }
  const data = [...new Map([...rows, ...out].map((c) => [c.time, c])).values()].sort((a, b) => a.time - b.time).slice(-limit);
  const ins = db().prepare(
    `INSERT OR REPLACE INTO candles (instrument, res, time, open, high, low, close, volume, turnover)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
  );
  db().transaction((list: Candle[]) => {
    for (const c of list) if (c.time <= closedThrough) ins.run(key, res, c.time, c.open, c.high, c.low, c.close, c.volume ?? 0);
  })(data);
  return { instrumentId: key, resolution: res, data, hasMore: data.length >= limit * 0.5, source };
}

/* ------------------------------------------------------------------ */
/* DVOL                                                                */
/* ------------------------------------------------------------------ */

const DVOL_RES: Partial<Record<Resolution, number>> = { "1m": 60, "1h": 3600, "12h": 43200, "1d": 86400 };
export const DVOL_BASES = ["BTC", "ETH"];

/** Deribit DVOL (30-day implied vol index), OHLC in vol points. */
export async function dvolHistory(base: string, res: Resolution, end: number, limit: number) {
  const secs = DVOL_RES[res];
  if (!secs) throw new Error(`DVOL resolutions: ${Object.keys(DVOL_RES).join(", ")}`);
  if (!DVOL_BASES.includes(base)) throw new Error(`DVOL is published for ${DVOL_BASES.join(", ")}`);
  const step = secs * 1000;
  return readThroughCandles(`deribit:index:DVOL-${base}`, res, end, limit, 1000, async (cursor, n) => {
    const r = await deribitGet<{ data: [number, number, number, number, number][] }>("get_volatility_index_data", {
      currency: base,
      start_timestamp: cursor - step * n,
      end_timestamp: cursor - 1,
      resolution: secs,
    });
    return r.data.map(([time, open, high, low, close]) => ({ time, open, high, low, close, volume: 0 }));
  }, "deribit");
}

/* ------------------------------------------------------------------ */
/* Realised volatility                                                 */
/* ------------------------------------------------------------------ */

/**
 * Realised (historical) vol, decimal, oldest first. Bybit's
 * `getHistoricalVolatility` is used when it has data for the base; otherwise
 * close-to-close vol is computed from daily perp candles (backfilled + cached
 * by the klines pipeline), which gives years of history for every coin.
 */
export async function realisedVol(base: string, window: number, days: number): Promise<BackfillResponse<SeriesPoint>> {
  const id = `rv:${base}:${window}d`;
  return cached(`opt:hist:${id}:${days}`, 10 * 60_000, async () => {
    try {
      const bb = await bybitHistoricalVol(base, window);
      if (bb.length > 30) return { instrumentId: id, data: bb.map((p) => ({ time: p.time, value: p.value > 3 ? p.value / 100 : p.value })), hasMore: false, source: "bybit" as const };
    } catch {
      /* fall through */
    }
    const k = await backfillKlines(`binance:perp:${base}USDT`, "1d", Date.now() + 864e5, days + window + 1);
    const closes = k.data;
    const data: SeriesPoint[] = [];
    const rets: number[] = [];
    for (let i = 1; i < closes.length; i++) rets.push(Math.log(closes[i].close / closes[i - 1].close));
    for (let i = window; i <= rets.length; i++) {
      const w = rets.slice(i - window, i);
      const m = w.reduce((s, x) => s + x, 0) / window;
      const v = w.reduce((s, x) => s + (x - m) ** 2, 0) / (window - 1);
      data.push({ time: closes[i].time, value: Math.sqrt(v * 365) });
    }
    return { instrumentId: id, data: data.slice(-days), hasMore: false, source: "binance" as const };
  });
}

/* ------------------------------------------------------------------ */
/* Per-option OHLC                                                     */
/* ------------------------------------------------------------------ */

const DERIBIT_RES: Partial<Record<Resolution, string>> = {
  "1m": "1", "5m": "5", "15m": "15", "30m": "30", "1h": "60", "2h": "120", "12h": "720", "1d": "1D",
};
const BINANCE_RES: Partial<Record<Resolution, string>> = {
  "1m": "1m", "5m": "5m", "15m": "15m", "30m": "30m", "1h": "1h", "2h": "2h", "4h": "4h", "12h": "12h", "1d": "1d", "1w": "1w",
};

/**
 * OHLC for one option contract in the venue's quote units (coin for Deribit
 * and OKX inverse, USD for linear contracts).
 */
export async function optionOhlc(instrumentId: string, res: Resolution, end: number, limit: number) {
  const [venue, , symbol] = instrumentId.split(":");
  const step = RESOLUTION_MS[res];
  if (venue === "bybit") {
    return bybitTradeHistory(db(), symbol, res, end, limit, () => bybitOptionTrades(symbol));
  }
  if (venue === "okx") {
    return readThroughCandles(instrumentId, res, end, limit, 100,
      (cursor, n) => okxCandles(symbol, res, cursor, n), "okx");
  }
  if (venue === "deribit") {
    const r = DERIBIT_RES[res];
    if (!r) throw new Error("unsupported resolution");
    return readThroughCandles(instrumentId, res, end, limit, 5000, async (cursor, n) => {
      const t = await deribitGet<any>("get_tradingview_chart_data", {
        instrument_name: symbol,
        resolution: r,
        start_timestamp: cursor - step * n,
        end_timestamp: cursor - 1,
      });
      if (t.status !== "ok") return [];
      return (t.ticks as number[]).map((time, i) => ({
        time, open: t.open[i], high: t.high[i], low: t.low[i], close: t.close[i], volume: t.volume[i],
      }));
    }, "deribit");
  }
  if (venue === "binance") {
    const r = BINANCE_RES[res];
    if (!r) throw new Error("unsupported resolution");
    return readThroughCandles(instrumentId, res, end, limit, 1500, async (cursor, n) => {
      const rows = await getJson<any[]>(
        `https://eapi.binance.com/eapi/v1/klines?symbol=${encodeURIComponent(symbol)}&interval=${r}&endTime=${cursor - 1}&limit=${Math.min(n, 1500)}`,
      );
      return rows.map((k) => ({
        time: Number(k.openTime ?? k[0]), open: Number(k.open ?? k[1]), high: Number(k.high ?? k[2]),
        low: Number(k.low ?? k[3]), close: Number(k.close ?? k[4]), volume: Number(k.volume ?? k[5]),
      }));
    }, "binance");
  }
  throw new Error("unsupported option venue");
}

/* ------------------------------------------------------------------ */
/* Trades / flow                                                       */
/* ------------------------------------------------------------------ */

// In memory only: every request has its own window, so SQLite rows would never be reused or removed.
const tradePages = new Map<string, { at: number; page: Promise<OptionTradesResponse> }>();

/** Deribit option prints for a base, oldest first. Requests within 15 s share a result. */
export function optionTrades(base: string, end: number, since: number, limit: number, minPremium: number) {
  const now = Date.now();
  for (const [k, v] of tradePages) if (now - v.at > 15_000) tradePages.delete(k);
  const key = [base, Math.floor(end / 15_000), Math.floor(since / 15_000), limit, minPremium].join(":");
  const hit = tradePages.get(key);
  if (hit) return hit.page;
  const page = loadDeribitTrades(base, end, since, limit, minPremium);
  tradePages.set(key, { at: now, page });
  page.catch(() => tradePages.delete(key));
  return page;
}

/**
 * Pages Deribit back from `end` until `limit` prints with premium ≥
 * `minPremium` are collected, `since` is reached, or 12 pages are read.
 */
async function loadDeribitTrades(base: string, end: number, since: number, limit: number, minPremium: number): Promise<OptionTradesResponse> {
  const currency = deribitCurrency(base);
  const out = new Map<string, OptionTrade>();
  // The main host silently returns nothing past 24 h. Stay clear of that edge.
  const recentFrom = Date.now() - 20 * 3600_000;
  let cursor = end;
  let reachedStart = false;
  for (let pageN = 0; pageN < 12 && out.size < limit; pageN++) {
    const recent = cursor > recentFrom;
    const from = recent ? Math.max(since, recentFrom) : since;
    const r = await deribitGet<{ trades: DeribitTrade[]; has_more: boolean }>("get_last_trades_by_currency_and_time", {
      currency,
      kind: "option",
      start_timestamp: from,
      end_timestamp: cursor,
      count: 1000,
      sorting: "desc",
    }, recent ? undefined : DERIBIT_HISTORY);
    for (const t of r.trades) {
      const n = normaliseDeribitTrade(t);
      if (n && n.base === base && n.premiumUsd >= minPremium) out.set(n.tradeId, n);
    }
    if (!r.has_more || !r.trades.length) {
      if (from > since) {
        cursor = from;
        continue;
      }
      reachedStart = true;
      break;
    }
    // Re-read the boundary millisecond: other prints can share it.
    const last = r.trades[r.trades.length - 1].timestamp;
    cursor = last < cursor ? last : cursor - 1;
  }
  const all = [...out.values()].sort((a, b) => a.time - b.time);
  const data = all.slice(-limit);
  return {
    instrumentId: `deribit:trades:${base}`, data, source: "deribit",
    hasMore: true, // Deribit keeps older prints than any window we ask for
    scannedTo: all.length > limit ? data[0].time : reachedStart ? since : cursor,
  };
}

/* ------------------------------------------------------------------ */
/* Chain metrics (snapshotted)                                         */
/* ------------------------------------------------------------------ */

export const metricKey = (base: string, key: MetricKey) => `optm:${base}:${key}`;

/**
 * Stored chain-metric history, bucketed to `res` (last value per bucket).
 * `atm30` for BTC/ETH is seeded before our first snapshot with DVOL closes
 * (DVOL is Deribit's 30-day implied vol index), so the panel has history
 * from day one.
 */
export async function metricHistory(base: string, key: MetricKey, res: Resolution, end: number, limit: number): Promise<BackfillResponse<SeriesPoint>> {
  const step = RESOLUTION_MS[res];
  const start = end - step * limit;
  const rows = db()
    .prepare(`SELECT time, value FROM series WHERE key = ? AND time >= ? AND time < ? ORDER BY time`)
    .all(metricKey(base, key), start, end) as SeriesPoint[];
  const bucket = new Map<number, number>();
  for (const r of rows) bucket.set(Math.floor(r.time / step) * step, r.value);
  let data: SeriesPoint[] = [...bucket.entries()].map(([time, value]) => ({ time, value }));
  let source: BackfillResponse<SeriesPoint>["source"] = "cache";
  if (key === "atm30" && DVOL_BASES.includes(base)) {
    const first = data[0]?.time ?? end;
    const dvRes: Resolution = step >= 864e5 ? "1d" : "1h";
    try {
      const dv = await dvolHistory(base, dvRes, Math.min(first, end), Math.ceil((Math.min(first, end) - start) / RESOLUTION_MS[dvRes]) + 1);
      const seed = dv.data.filter((c) => c.time >= start && c.time < first).map((c) => ({ time: c.time, value: c.close / 100 }));
      if (seed.length) {
        const b2 = new Map<number, number>();
        for (const p of seed) b2.set(Math.floor(p.time / step) * step, p.value);
        data = [...[...b2.entries()].map(([time, value]) => ({ time, value })), ...data];
        source = "deribit";
      }
    } catch {
      /* seed is best-effort */
    }
  }
  const oldest = db().prepare(`SELECT MIN(time) AS t FROM series WHERE key = ?`).get(metricKey(base, key)) as { t: number | null };
  return {
    instrumentId: metricKey(base, key),
    resolution: res,
    data,
    hasMore: oldest.t != null && oldest.t < start,
    source,
  };
}

