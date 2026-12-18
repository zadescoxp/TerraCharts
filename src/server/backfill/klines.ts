import "server-only";
import { RESOLUTION_MS, type BackfillResponse, type Candle, type Resolution } from "@/core/types";
import { db } from "../db";
import { CONNECTORS, resolveInstrument } from "../venues";

/**
 * Candle backfill with a read-through SQLite cache.
 *
 * - Closed bars are cached forever; the still-open bar is never served from cache.
 * - If the cache holds (nearly) the full window requested, it answers directly.
 * - Otherwise the venue is paged until `limit` bars are collected or history runs out,
 *   and everything fetched is upserted.
 */
export async function backfillKlines(
  instrumentId: string,
  res: Resolution,
  endTime: number,
  limit: number,
): Promise<BackfillResponse<Candle>> {
  const inst = await resolveInstrument(instrumentId);
  if (!inst) throw new Error(`unknown instrument ${instrumentId}`);
  const conn = CONNECTORS[inst.venue]!;
  const step = RESOLUTION_MS[res];
  const now = Date.now();
  const openBar = Math.floor(now / step) * step;
  const end = Math.min(endTime, now + step);
  const start = end - step * limit;

  const rows = db()
    .prepare(
      `SELECT time, open, high, low, close, volume, turnover FROM candles
       WHERE instrument = ? AND res = ? AND time >= ? AND time < ? AND time < ? ORDER BY time`,
    )
    .all(instrumentId, res, start, end, openBar) as Candle[];

  const closedWanted = Math.max(0, Math.min(limit, Math.floor((Math.min(end, openBar) - start) / step)));
  const needsOpenBar = end > openBar;
  if (rows.length >= closedWanted * 0.97 && closedWanted > 0 && !needsOpenBar) {
    return { instrumentId, resolution: res, data: rows, hasMore: true, source: "cache" };
  }

  // Page from the venue, newest to oldest.
  const out: Candle[] = [];
  let cursor = end;
  while (out.length < limit) {
    const batch = await conn.fetchKlines(inst, res, cursor, Math.min(conn.maxKlines, limit - out.length));
    const older = batch.filter((c) => c.time < cursor);
    if (!older.length) break;
    out.unshift(...older);
    cursor = older[0].time;
    if (older.length < Math.min(conn.maxKlines, limit) * 0.5) break; // history exhausted
  }
  const dedup = [...new Map(out.map((c) => [c.time, c])).values()]
    .sort((a, b) => a.time - b.time)
    .slice(-limit);

  const ins = db().prepare(
    `INSERT OR REPLACE INTO candles (instrument, res, time, open, high, low, close, volume, turnover)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  db().transaction((list: Candle[]) => {
    for (const c of list) {
      if (c.time >= openBar) continue; // never persist the live bar
      ins.run(instrumentId, res, c.time, c.open, c.high, c.low, c.close, c.volume, c.turnover ?? null);
    }
  })(dedup);

  return {
    instrumentId,
    resolution: res,
    data: dedup,
    hasMore: dedup.length >= limit * 0.5,
    source: inst.venue,
  };
}
