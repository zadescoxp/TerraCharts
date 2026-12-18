import type Database from "better-sqlite3";

export interface Liquidation {
  time: number;
  long: number;
  short: number;
}

export function bucket(time: number, step: number) {
  const offset = step === 604800000 ? 4 * 86400000 : 0;
  return Math.floor((time - offset) / step) * step + offset;
}

/** Keep venue statistics separate from individual prints. Native interval
 * prevents counting overlapping 5m and hourly requests twice. */
export function liquidationStore(db: Database.Database) {
  db.exec(`CREATE TABLE IF NOT EXISTS liquidations (
    instrument TEXT, period INTEGER, time INTEGER, event TEXT,
    longs REAL NOT NULL, shorts REAL NOT NULL,
    PRIMARY KEY (instrument, period, time, event)
  ) WITHOUT ROWID`);
  const put = db.prepare("INSERT OR REPLACE INTO liquidations VALUES (?, ?, ?, ?, ?, ?)");
  const read = db.prepare(`SELECT time, longs, shorts FROM liquidations
    WHERE instrument=? AND period=? AND time>=? AND time<? ORDER BY time`);
  return {
    save: db.transaction((id: string, period: number, points: (Liquidation & { event?: string })[]) => {
      for (const p of points) {
        if (!Number.isSafeInteger(p.time) || p.time <= 0 || !Number.isFinite(p.long + p.short) ||
            p.long < 0 || p.short < 0 || (!period && !p.event)) continue;
        put.run(id, period, p.time, p.event ?? "", p.long, p.short);
      }
    }),
    bars(id: string, period: number, start: number, end: number, step: number) {
      const bars = new Map<number, Liquidation>();
      for (const row of read.iterate(id, period, start, end) as Iterable<{time: number; longs: number; shorts: number}>) {
        const time = bucket(row.time, step);
        const p = bars.get(time) ?? { time, long: 0, short: 0 };
        p.long += row.longs;
        p.short += row.shorts;
        bars.set(time, p);
      }
      return [...bars.values()];
    },
  };
}

/** Exchange position side for Bybit, closing order side for Binance. */
export function liquidationPrint(venue: "bybit" | "binance" | "okx", time: number,
  side: string, size: number, price: number, ordinal = 0) {
  if (!Number.isSafeInteger(time) || time <= 0 || !["buy", "sell"].includes(side.toLowerCase()) ||
      !(size > 0 && price > 0 && Number.isFinite(size * price))) return null;
  const long = (side.toLowerCase() === "buy") === (venue === "bybit");
  return { time, event: [side, size, price, ordinal].join(":"), long: long ? size * price : 0, short: long ? 0 : size * price };
}
