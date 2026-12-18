import type Database from "better-sqlite3";
import { RESOLUTION_MS, type BackfillResponse, type Candle, type Resolution } from "../../core/types";

type Print = {
  symbol: string;
  execId: string;
  seq?: string;
  time: string;
  price: string;
  size: string;
};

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
  CREATE INDEX IF NOT EXISTS bybit_option_time ON bybit_option_trade(symbol, time, seq)`);

  const insert = db.prepare("INSERT OR IGNORE INTO bybit_option_trade VALUES (?, ?, ?, ?, ?, ?)");
  db.transaction(() => {
    for (const t of recent) {
      const time = Number(t.time), price = Number(t.price), size = Number(t.size);
      if (!t.symbol || !t.execId || !Number.isSafeInteger(time) || time <= 0 ||
          !Number.isFinite(price) || price <= 0 || !Number.isFinite(size) || size <= 0) continue;
      insert.run(t.symbol, t.execId, time, t.seq ?? 0, price, size);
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
