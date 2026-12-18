import "server-only";
import { RESOLUTION_MS, type BackfillResponse, type Candle, type Instrument, type Resolution, type Venue } from "../../core/types";
import { db } from "../db";
import { withTimeout } from "../timeout";
import { CONNECTORS, resolveInstrument } from "../venues";

// These venues alias unsupported intervals to a different granularity.
// Only read/write the native resolution cache, bypassing legacy aliased rows.
const ROLLUPS: Partial<Record<Venue, Partial<Record<Resolution, Resolution>>>> = {
  deribit: { "4h": "2h", "1w": "1d" },
  gate: { "3m": "1m", "2h": "1h", "6h": "1h", "12h": "4h" },
  hyperliquid: { "6h": "2h" },
  bitget: { "2h": "1h" },
};

const LIVE_MEMO_MS = 2_000;
const requests = new Map<string, Promise<BackfillResponse<Candle>>>();

/**
 * Many charts on one market share a single venue request: identical requests
 * in flight are joined, and a live page is reused for two seconds. Without
 * this every viewer costs a venue call, which ends in a rate-limit ban.
 */
export function backfillKlines(
  instrumentId: string,
  res: Resolution,
  endTime: number,
  limit: number,
): Promise<BackfillResponse<Candle>> {
  const live = endTime > Date.now();
  const key = `${instrumentId}|${res}|${live ? "live" : endTime}|${limit}`;
  const running = requests.get(key);
  if (running) return running;
  const request = loadKlines(instrumentId, res, endTime, limit);
  requests.set(key, request);
  const forget = () => void (requests.get(key) === request && requests.delete(key));
  request.then(() => (live ? setTimeout(forget, LIVE_MEMO_MS) : forget()), forget);
  return request;
}

/** A bar a chart can draw: finite, positive prices, with the body inside the range. */
export function validCandle(c: Candle): boolean {
  return (
    Number.isSafeInteger(c.time) &&
    [c.open, c.high, c.low, c.close].every((v) => Number.isFinite(v) && v > 0) &&
    c.high >= Math.max(c.open, c.close) && c.low <= Math.min(c.open, c.close) &&
    Number.isFinite(c.volume) && c.volume >= 0
  );
}

/**
 * Candle backfill with a read-through SQLite cache.
 *
 * - Closed bars are cached forever; the still-open bar is never served from cache.
 * - If the cache holds the full window requested, it answers directly.
 * - Otherwise the venue is paged until `limit` bars are collected or history runs out,
 *   and everything fetched is upserted.
 */
async function loadKlines(
  instrumentId: string,
  res: Resolution,
  endTime: number,
  limit: number,
): Promise<BackfillResponse<Candle>> {
  const inst = await resolveInstrument(instrumentId);
  if (!inst) throw new Error(`unknown instrument ${instrumentId}`);
  const native = ROLLUPS[inst.venue]?.[res];
  if (!native) return nativeKlines(inst, res, endTime, limit);

  const step = RESOLUTION_MS[res];
  const unit = RESOLUTION_MS[native];
  const offset = res === "1w" ? 4 * RESOLUTION_MS["1d"] + 8 * RESOLUTION_MS["1h"] : 0; // Deribit daily sessions start at 08:00 UTC
  const bucket = (time: number) => Math.floor((time - offset) / step) * step + offset;
  const now = Date.now();
  const newest = bucket(Math.min(endTime - 1, now));
  const oldest = newest - (limit - 1) * step;
  const end = Math.min(newest + step, now + 1);
  const source = await nativeKlines(inst, native, end, Math.ceil((end - oldest) / unit));
  const groups = new Map<number, Candle[]>();
  for (const bar of source.data) {
    const time = bucket(bar.time);
    if (time < oldest) continue;
    const group = groups.get(time) ?? [];
    group.push(bar);
    groups.set(time, group);
  }
  const data: Candle[] = [];
  for (const [time, bars] of groups) {
    // Never report an incomplete historical bucket as a closed candle.
    if (time + step <= now && bars.length !== step / unit) continue;
    if (bars.some((bar, index) => bar.time !== time + index * unit)) continue;
    data.push({
      time,
      open: bars[0].open,
      high: Math.max(...bars.map((b) => b.high)),
      low: Math.min(...bars.map((b) => b.low)),
      close: bars[bars.length - 1].close,
      volume: bars.reduce((sum, b) => sum + b.volume, 0),
      turnover: bars.every((b) => b.turnover != null)
        ? bars.reduce((sum, b) => sum + b.turnover!, 0)
        : undefined,
    });
  }
  return { ...source, resolution: res, data };
}

async function nativeKlines(
  inst: Instrument,
  res: Resolution,
  endTime: number,
  limit: number,
): Promise<BackfillResponse<Candle>> {
  const instrumentId = inst.id;
  const conn = CONNECTORS[inst.venue]!;
  const step = RESOLUTION_MS[res];
  const now = Date.now();
  // Weekly bars can start on Monday, not the epoch weekday. Test each close.
  const closedThrough = now - step;
  const end = Math.min(endTime, now + 1);
  const start = end - step * limit;

  const rows = db()
    .prepare(
      `SELECT time, open, high, low, close, volume, turnover FROM candles
       WHERE instrument = ? AND res = ? AND time >= ? AND time < ? AND time <= ? ORDER BY time`,
    )
    .all(instrumentId, res, start, end, closedThrough) as Candle[];

  if (rows.length === limit && rows.every((bar, i) => !i || bar.time - rows[i - 1].time === step)) {
    return { instrumentId, resolution: res, data: rows, hasMore: true, source: "cache" };
  }

  // A short page can be a venue cap. Advance by the oldest unique timestamp,
  // regardless of response order, and bound requests for pathological feeds.
  const fresh = new Map<number, Candle>();
  let cursor = end;
  let exhausted = false;
  for (let page = 0; page < 64 && fresh.size < limit; page++) {
    const batch = await withTimeout(conn.fetchKlines(inst, res, cursor, Math.min(conn.maxKlines, limit - fresh.size)), 15_000, inst.venue);
    let oldest = cursor;
    for (const bar of batch) {
      if (!Number.isSafeInteger(bar.time) || bar.time >= cursor) continue;
      oldest = Math.min(oldest, bar.time);
      if (validCandle(bar)) fresh.set(bar.time, bar);
    }
    if (oldest === cursor) {
      exhausted = true;
      break;
    }
    cursor = oldest;
  }

  try {
    const ins = db().prepare(
      `INSERT OR REPLACE INTO candles (instrument, res, time, open, high, low, close, volume, turnover)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    db().transaction((list: Iterable<Candle>) => {
      for (const c of list) {
        if (c.time > closedThrough) continue; // never persist the live bar
        ins.run(instrumentId, res, c.time, c.open, c.high, c.low, c.close, c.volume, c.turnover ?? null);
      }
    })(fresh.values());
  } catch (e) {
    // A full or locked disk must not withhold bars we already have.
    console.error("[klines] cache write:", (e as Error).message);
  }

  // Preserve closed bars that have since fallen outside venue retention.
  const merged = new Map(rows.map((bar) => [bar.time, bar]));
  for (const [time, bar] of fresh) merged.set(time, bar);
  const data = [...merged.values()].sort((a, b) => a.time - b.time).slice(-limit);

  return {
    instrumentId,
    resolution: res,
    data,
    hasMore: !exhausted || data.length === limit,
    source: inst.venue,
  };
}
