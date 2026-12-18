import type Database from "better-sqlite3";
import { RESOLUTION_MS, type BackfillResponse, type Candle, type Resolution } from "../../core/types";
import { parseDmy } from "../../options/deribit";
import type { OptionTrade, OptionTradesResponse } from "../../options/types";

type Print = {
  symbol: string;
  execId: string;
  seq?: string;
  time: string;
  price: string;
  size: string;
  side?: string;
  /** Trade IV, decimal. */
  iv?: string;
  /** Index price. */
  iP?: string;
  isBlockTrade?: boolean;
};

/** "BTC-26MAR27-65000-C-USDT" or "BTC-26MAR27-65000-C". */
export function parseBybitOption(symbol: string) {
  const p = symbol.split("-");
  if (p.length < 4) return null;
  const expiry = parseDmy(p[1]);
  const strike = Number(p[2]);
  if (!Number.isFinite(expiry) || !(strike > 0)) return null;
  return { base: p[0], expiry, strike, optionType: p[3] === "C" ? ("call" as const) : ("put" as const) };
}

type History = BackfillResponse<Candle> & {
  coverage: {
    partial: true;
    method: "recent-trades";
    firstTrade: number | null;
    lastTrade: number | null;
    trades: number;
  };
};

export function persistBybitTrades(db: Database.Database, recent: Print[]) {
  db.exec(`CREATE TABLE IF NOT EXISTS bybit_option_trade (
    symbol TEXT NOT NULL, id TEXT NOT NULL, time INTEGER NOT NULL,
    seq INTEGER NOT NULL, price REAL NOT NULL, size REAL NOT NULL,
    PRIMARY KEY (symbol, id)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS bybit_option_time ON bybit_option_trade(symbol, time, seq);
  -- Taker side and IV, used by the flow view. Prints saved before this table existed have no row here.
  CREATE TABLE IF NOT EXISTS bybit_option_flow (
    symbol TEXT NOT NULL, id TEXT NOT NULL, time INTEGER NOT NULL,
    side TEXT NOT NULL, iv REAL, index_price REAL NOT NULL, block INTEGER NOT NULL,
    PRIMARY KEY (symbol, id)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS bybit_option_flow_time ON bybit_option_flow(time)`);

  const insert = db.prepare("INSERT OR IGNORE INTO bybit_option_trade VALUES (?, ?, ?, ?, ?, ?)");
  const detail = db.prepare("INSERT OR IGNORE INTO bybit_option_flow VALUES (?, ?, ?, ?, ?, ?, ?)");
  db.transaction(() => {
    for (const t of recent) {
      const time = Number(t.time), price = Number(t.price), size = Number(t.size);
      if (!t.symbol || !t.execId || !Number.isSafeInteger(time) || time <= 0 ||
          !Number.isFinite(price) || price <= 0 || !Number.isFinite(size) || size <= 0) continue;
      insert.run(t.symbol, t.execId, time, t.seq ?? 0, price, size);
      const index = Number(t.iP), iv = Number(t.iv);
      if ((t.side === "Buy" || t.side === "Sell") && index > 0) {
        detail.run(t.symbol, t.execId, time, t.side.toLowerCase(), iv > 0 ? iv : null, index, t.isBlockTrade ? 1 : 0);
      }
    }
  })();
}

/**
 * Bybit exposes recent option executions without an end cursor. Save raw prints
 * across requests so overlapping pages do not inflate volume or discard older
 * trades within a bucket. Missing periods are unknown, never zero-filled.
 */
export async function bybitTradeHistory(
  db: Database.Database,
  symbol: string,
  resolution: Resolution,
  end: number,
  limit: number,
  fetchRecent: () => Promise<Print[]>,
): Promise<History> {
  let recent: Print[] = [];
  let failure: Error | undefined;
  try {
    recent = await fetchRecent();
  } catch (e) {
    failure = e instanceof Error ? e : new Error("Bybit unavailable");
  }
  persistBybitTrades(db, recent.filter((t) => t.symbol === symbol));

  const step = RESOLUTION_MS[resolution];
  // Weekly candles start on Monday UTC.
  const offset = resolution === "1w" ? 4 * 86400000 : 0;
  const bucket = (time: number) => Math.floor((time - offset) / step) * step + offset;
  const stop = Math.min(Date.now() + 1, end);
  const start = bucket(stop - 1) - (Math.floor(limit) - 1) * step;
  const rows = db.prepare(`SELECT time, price, size FROM bybit_option_trade
    WHERE symbol = ? AND time >= ? AND time < ? ORDER BY time, seq, id`).iterate(symbol, start, stop);
  const data: Candle[] = [];
  const coverage: History["coverage"] = {
    partial: true, method: "recent-trades", firstTrade: null, lastTrade: null, trades: 0,
  };
  for (const row of rows) {
    const { time, price, size } = row as { time: number; price: number; size: number };
    coverage.firstTrade ??= time;
    coverage.lastTrade = time;
    coverage.trades++;
    const openTime = bucket(time);
    const last = data.at(-1);
    if (!last || last.time !== openTime) {
      data.push({ time: openTime, open: price, high: price, low: price, close: price, volume: size });
    } else {
      last.high = Math.max(last.high, price);
      last.low = Math.min(last.low, price);
      last.close = price;
      last.volume += size;
    }
  }
  if (failure && !data.length) throw failure;
  const older = db.prepare("SELECT 1 FROM bybit_option_trade WHERE symbol = ? AND time < ? LIMIT 1").get(symbol, start);
  return {
    instrumentId: `bybit:option:${symbol}`, resolution, data, hasMore: !!older,
    source: failure ? "cache" : "bybit", coverage,
  };
}

/**
 * Saved Bybit prints for a base in [since, end], oldest first. Coverage is
 * whatever the collector observed, so quiet stretches may be gaps.
 */
export function bybitFlow(
  db: Database.Database, base: string, end: number, since: number, limit: number, minPremium: number,
): OptionTradesResponse {
  persistBybitTrades(db, []); // make sure the tables exist
  const rows = db.prepare(`SELECT t.symbol, t.id, t.time, t.price, t.size, f.side, f.iv, f.index_price, f.block
    FROM bybit_option_flow f JOIN bybit_option_trade t ON t.symbol = f.symbol AND t.id = f.id
    WHERE f.time >= ? AND f.time <= ? AND f.symbol >= ? AND f.symbol < ? AND t.price * t.size >= ?
    ORDER BY f.time DESC, t.seq DESC LIMIT ?`)
    .all(since, end, `${base}-`, `${base}.`, minPremium, limit + 1) as {
      symbol: string; id: string; time: number; price: number; size: number;
      side: "buy" | "sell"; iv: number | null; index_price: number; block: number;
    }[];
  const truncated = rows.length > limit;
  const data: OptionTrade[] = [];
  for (const r of rows.slice(0, limit).reverse()) {
    const p = parseBybitOption(r.symbol);
    if (!p) continue;
    data.push({
      ...p, instrumentId: `bybit:option:${r.symbol}`, venue: "bybit", tradeId: r.id, time: r.time,
      price: r.price, size: r.size, side: r.side, iv: r.iv ?? undefined, block: !!r.block,
      premiumUsd: r.price * r.size, indexPrice: r.index_price,
    });
  }
  const first = db.prepare("SELECT MIN(time) AS t FROM bybit_option_flow WHERE symbol >= ? AND symbol < ?")
    .get(`${base}-`, `${base}.`) as { t: number | null };
  return {
    instrumentId: `bybit:trades:${base}`, data, source: "bybit",
    hasMore: truncated || (first.t != null && first.t < since),
    scannedTo: truncated && data.length ? data[0].time : since,
    recordedSince: first.t,
  };
}
