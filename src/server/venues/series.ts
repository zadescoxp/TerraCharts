import "server-only";
import { RestClient as OkxClient } from "okx-api";
import { RESOLUTION_MS, type BackfillResponse, type Instrument, type Resolution, type SeriesPoint, type Venue } from "@/core/types";
import { db } from "../db";
import { backfillKlines } from "../backfill/klines";
import { deribitGet } from "./deribit";
import { allInstruments, CONNECTORS, resolveInstrument } from "./index";
import { allTickers } from "./tickers";

/**
 * Backfill for market series (funding, open interest, basis) with a
 * read-through cache in the SQLite `series` table, keyed
 * `<metric>:<instrumentId>[:<res>]`. Closed points are cached; a request whose
 * window the cache already covers is answered without calling the venue.
 *
 * Venues without a history API for a metric (Hyperliquid/Bitget/Deribit OI)
 * fall back to our own snapshots, recorded every 5 minutes by `startSnapshots`.
 */

const okx = new OkxClient();

type Fetch = (end: number, limit: number) => Promise<SeriesPoint[]>;

function readSeries(key: string, start: number, end: number): SeriesPoint[] {
  return db()
    .prepare("SELECT time, value FROM series WHERE key = ? AND time >= ? AND time < ? ORDER BY time")
    .all(key, start, end) as SeriesPoint[];
}

export function writeSeries(key: string, pts: SeriesPoint[], before = Infinity) {
  const ins = db().prepare("INSERT OR REPLACE INTO series (key, time, value) VALUES (?, ?, ?)");
  db().transaction((list: SeriesPoint[]) => {
    for (const p of list) if (p.time < before && Number.isFinite(p.value)) ins.run(key, p.time, p.value);
  })(pts);
}

/** Generic read-through backfill: page the venue newest→oldest until `limit` points. */
async function backfillSeries(
  key: string,
  step: number,
  end: number,
  limit: number,
  fetchPage: Fetch,
  source: Venue,
  instrumentId: string,
  res?: Resolution,
): Promise<BackfillResponse<SeriesPoint>> {
  const now = Date.now();
  const openBucket = Math.floor(now / step) * step;
  const start = end - step * limit;
  const cachedRows = readSeries(key, start, Math.min(end, openBucket));
  const wanted = Math.max(1, Math.floor((Math.min(end, openBucket) - start) / step));
  if (cachedRows.length >= wanted * 0.95 && end <= openBucket) {
    return { instrumentId, resolution: res, data: cachedRows, hasMore: true, source: "cache" };
  }
  const out: SeriesPoint[] = [];
  let cursor = end;
  for (let page = 0; page < 20 && out.length < limit; page++) {
    let batch: SeriesPoint[];
    try {
      batch = await fetchPage(cursor, limit - out.length);
    } catch (e) {
      if (out.length || cachedRows.length) break;
      throw e;
    }
    const older = batch.filter((p) => p.time < cursor).sort((a, b) => a.time - b.time);
    if (!older.length) break;
    out.unshift(...older);
    cursor = older[0].time;
  }
  const merged = [...new Map([...cachedRows, ...out].map((p) => [p.time, p])).values()]
    .filter((p) => p.time < end)
    .sort((a, b) => a.time - b.time)
    .slice(-limit);
  writeSeries(key, out, openBucket);
  return { instrumentId, resolution: res, data: merged, hasMore: out.length >= limit * 0.5, source };
}

// ---------------------------------------------------------------- funding

const FUNDING_STEP: Partial<Record<Venue, number>> = { hyperliquid: 3_600_000, deribit: 3_600_000 };

function fundingFetcher(inst: Instrument): Fetch | null {
  const c = CONNECTORS[inst.venue];
  if (c?.fetchFunding) return (end, limit) => c.fetchFunding!(inst, end, limit);
  if (inst.venue === "okx") {
    return async (end, limit) => {
      const rows = (await okx.getFundingRateHistory({ instId: inst.venueSymbol, after: String(end), limit: String(Math.min(limit, 400)) } as any)) as any[];
      return rows.map((r) => ({ time: Number(r.fundingTime), value: Number(r.realizedRate ?? r.fundingRate) }));
    };
  }
  if (inst.venue === "deribit") {
    // Hourly points; interest_8h is the 8h-equivalent rate, as Deribit quotes it.
    return async (end, limit) => {
      const span = Math.min(limit, 720) * 3_600_000;
      const rows = await deribitGet<any[]>("get_funding_rate_history", {
        instrument_name: inst.venueSymbol,
        start_timestamp: end - span,
        end_timestamp: end - 1,
      });
      return rows.map((r) => ({ time: Number(r.timestamp), value: Number(r.interest_8h) }));
    };
  }
  return null;
}

export async function backfillFunding(instrumentId: string, end: number, limit: number) {
  const inst = await resolveInstrument(instrumentId);
  if (!inst) throw new Error(`unknown instrument ${instrumentId}`);
  if (inst.kind !== "perp") throw new Error("funding exists only for perpetuals");
  const f = fundingFetcher(inst);
  const key = `funding:${instrumentId}`;
  if (!f) return snapshotSeries(`snap:funding:${instrumentId}`, instrumentId, end, limit, 300_000);
  return backfillSeries(key, FUNDING_STEP[inst.venue] ?? 8 * 3_600_000, end, limit, f, inst.venue, instrumentId);
}

// ---------------------------------------------------------------- open interest

const OKX_OI_PERIOD: Partial<Record<Resolution, string>> = { "5m": "5m", "1h": "1H", "1d": "1D" };

/** OI history in USD notional. */
function oiFetcher(inst: Instrument, res: Resolution): Fetch | null {
  if (inst.venue === "okx") {
    const period = OKX_OI_PERIOD[res];
    if (!period) return null;
    return async (end, limit) => {
      const rows = (await okx.getOpenInterestHistory({ instId: inst.venueSymbol, period, end: String(end - 1), limit: String(Math.min(limit, 100)) } as any)) as any[];
      return rows.map((r) => ({ time: Number(r[0]), value: Number(r[3]) }));
    };
  }
  const c = CONNECTORS[inst.venue];
  if (!c?.fetchOpenInterest) return null;
  if (inst.venue === "bybit") {
    // Bybit reports OI in base units: value it at each bar's close.
    return async (end, limit) => {
      const pts = await c.fetchOpenInterest!(inst, res, end, limit);
      if (!pts.length) return pts;
      const k = await backfillKlines(inst.id, res, end, Math.min(1000, pts.length + 5));
      const close = new Map(k.data.map((b) => [b.time, b.close]));
      // Omit missing closes instead of valuing historical OI at today's price.
      return pts.flatMap((p) => {
        const price = close.get(p.time);
        return price ? [{ time: p.time, value: p.value * price }] : [];
      });
    };
  }
  return (end, limit) => c.fetchOpenInterest!(inst, res, end, limit);
}

export async function backfillOpenInterest(instrumentId: string, res: Resolution, end: number, limit: number) {
  const inst = await resolveInstrument(instrumentId);
  if (!inst) throw new Error(`unknown instrument ${instrumentId}`);
  const f = oiFetcher(inst, res);
  if (!f) return snapshotSeries(`snap:oi:${instrumentId}`, instrumentId, end, limit, Math.max(RESOLUTION_MS[res], 300_000), res);
  return backfillSeries(`oi-usd:${instrumentId}:${res}`, RESOLUTION_MS[res], end, limit, f, inst.venue, instrumentId, res);
}

/**
 * Aggregated OI for one underlying: sum of every venue's perp OI (USD),
 * bucketed to `res`. Each leg is backfilled independently; buckets where a
 * venue has no point carry its previous value forward.
 */
export async function aggregateOpenInterest(base: string, res: Resolution, end: number, limit: number, venues?: Venue[]) {
  const tick = await allTickers();
  const oiBy = new Map(tick.map((t) => [t.instrumentId, t.openInterest ?? 0]));
  // One perp per venue: the one with the largest current OI (USDT over USDC, linear over inverse).
  const perVenue = new Map<Venue, Instrument>();
  for (const i of await allInstruments()) {
    if (i.kind !== "perp" || i.base !== base || (venues && !venues.includes(i.venue))) continue;
    const cur = perVenue.get(i.venue);
    if (!cur || (oiBy.get(i.id) ?? 0) > (oiBy.get(cur.id) ?? 0)) perVenue.set(i.venue, i);
  }
  const step = RESOLUTION_MS[res];
  const legs = await Promise.allSettled(
    [...perVenue.values()].map(async (i) => ({ inst: i, res: await backfillOpenInterest(i.id, res, end, limit) })),
  );
  const series: Record<string, SeriesPoint[]> = {};
  const buckets = new Set<number>();
  const minPts = Math.min(20, Math.floor(limit * 0.3));
  const partial: string[] = [];
  for (const l of legs) {
    if (l.status !== "fulfilled" || !l.value.res.data.length) continue;
    // Legs with only a few own snapshots would make the total jump when they start: report them apart.
    if (l.value.res.data.length < minPts) {
      partial.push(l.value.inst.id);
      continue;
    }
    const pts = l.value.res.data.map((p) => ({ time: Math.floor(p.time / step) * step, value: p.value }));
    series[l.value.inst.id] = pts;
    pts.forEach((p) => buckets.add(p.time));
  }
  const times = [...buckets].sort((a, b) => a - b).slice(-limit);
  const total: SeriesPoint[] = [];
  const cursors = Object.fromEntries(Object.keys(series).map((k) => [k, { i: 0, v: undefined as number | undefined }]));
  for (const t of times) {
    let sum = 0;
    let n = 0;
    for (const [id, pts] of Object.entries(series)) {
      const c = cursors[id];
      while (c.i < pts.length && pts[c.i].time <= t) c.v = pts[c.i++].value;
      if (c.v !== undefined) {
        sum += c.v;
        n++;
      }
    }
    if (n) total.push({ time: t, value: sum });
  }
  // Drop the leading stretch where only some venues had history yet.
  const legsN = Object.keys(series).length;
  const firstFull = times.findIndex((t) => Object.values(series).every((pts) => pts[0].time <= t));
  const data = firstFull > 0 && legsN > 1 ? total.slice(firstFull) : total;
  return {
    instrumentId: `agg:${base}`,
    resolution: res,
    data,
    hasMore: false,
    source: "cache" as const,
    legs: Object.fromEntries(Object.entries(series).map(([id, pts]) => [id, pts.slice(-limit)])),
    /** Instruments whose OI is in `current` but not in the history (no venue history API yet). */
    partial,
    current: Object.fromEntries([...perVenue.values()].map((i) => [i.id, oiBy.get(i.id) ?? 0])),
  };
}

// ---------------------------------------------------------------- basis

/**
 * Annualised basis history of a dated future against its venue's perp of the
 * same underlying (or the index perp when none): (F/P − 1) × 365d / days-left,
 * from cached candles of both legs.
 */
export async function backfillBasis(instrumentId: string, res: Resolution, end: number, limit: number) {
  const fut = await resolveInstrument(instrumentId);
  if (!fut || fut.kind !== "future" || !fut.expiry) throw new Error("basis needs a dated future");
  const all = await allInstruments();
  const ref =
    all.find((i) => i.venue === fut.venue && i.kind === "perp" && i.base === fut.base && i.quote === fut.quote && i.linear === fut.linear) ??
    all.find((i) => i.venue === fut.venue && i.kind === "perp" && i.base === fut.base) ??
    all.find((i) => i.venue === "binance" && i.kind === "perp" && i.base === fut.base);
  if (!ref) throw new Error("no reference perp for basis");
  const key = `basis:${instrumentId}:${res}`;
  const step = RESOLUTION_MS[res];
  const fetchPage: Fetch = async (e, l) => {
    const [a, b] = await Promise.all([backfillKlines(fut.id, res, e, l), backfillKlines(ref.id, res, e, l)]);
    const pClose = new Map(b.data.map((c) => [c.time, c.close]));
    return a.data.flatMap((c) => {
      const p = pClose.get(c.time);
      const days = (fut.expiry! - c.time) / 86_400_000;
      if (!p || days <= 0.5) return [];
      return [{ time: c.time, value: (c.close / p - 1) * (365 / days) }];
    });
  };
  const r = await backfillSeries(key, step, end, limit, fetchPage, fut.venue, instrumentId, res);
  return { ...r, reference: ref.id };
}

// ---------------------------------------------------------------- snapshots

function snapshotSeries(key: string, instrumentId: string, end: number, limit: number, step: number, res?: Resolution): BackfillResponse<SeriesPoint> {
  const rows = readSeries(key, end - step * limit * 3, end);
  // Downsample to `step` buckets (last value wins).
  const by = new Map<number, number>();
  for (const r of rows) by.set(Math.floor(r.time / step) * step, r.value);
  const data = [...by].map(([time, value]) => ({ time, value })).slice(-limit);
  return { instrumentId, resolution: res, data, hasMore: false, source: "cache" };
}

declare global {
  var __terraSnapTimer: ReturnType<typeof setInterval> | undefined;
}

/** Record OI + funding of every perp each 5 minutes (venues without history APIs rely on this). */
export function startSnapshots() {
  if (globalThis.__terraSnapTimer) return;
  const run = async () => {
    try {
      const t = Math.floor(Date.now() / 300_000) * 300_000;
      const list = await allTickers();
      const ins = db().prepare("INSERT OR REPLACE INTO series (key, time, value) VALUES (?, ?, ?)");
      db().transaction(() => {
        for (const x of list) {
          if (Date.now() - x.time > 60_000) continue;
          if (x.openInterest) ins.run(`snap:oi:${x.instrumentId}`, t, x.openInterest);
          if (x.funding !== undefined) ins.run(`snap:funding:${x.instrumentId}`, t, x.funding);
        }
      })();
    } catch (e) {
      console.warn("[snapshots]", (e as Error).message);
    }
  };
  globalThis.__terraSnapTimer = setInterval(run, 300_000);
  globalThis.__terraSnapTimer.unref?.();
  void run();
}
