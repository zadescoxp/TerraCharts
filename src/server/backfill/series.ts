import "server-only";
import {
  RESOLUTION_MS,
  type BackfillResponse,
  type Instrument,
  type Resolution,
  type SeriesPoint,
  type Venue,
} from "../../core/types";
import { db } from "../db";
import { CONNECTORS, resolveInstrument } from "../venues";
import type { VenueConnector } from "../venues/types";

/**
 * Derivatives series backfill (open interest, funding, long/short ratio, index,
 * premium, taker volume) with a read-through SQLite cache in the `series` table.
 *
 * Key: `${kind}:${instrumentId}:${res}`. Closed points are cached forever; points
 * inside the most recent step are always re-fetched. When the venue runs out of
 * history, the oldest time is remembered in kv (`series-floor:<key>`) so the
 * client gets `hasMore: false` and stops paging.
 */
export const SERIES_KINDS = ["oi", "funding", "lsr", "index", "premium", "taker"] as const;
export type SeriesKind = (typeof SERIES_KINDS)[number];

type Fetch = (inst: Instrument, res: Resolution, endTime: number, limit: number) => Promise<SeriesPoint[]>;

/** Resolutions each venue's statistics endpoints (OI, long/short) support. */
const STAT_RES: Partial<Record<Venue, Resolution[]>> = {
  binance: ["5m", "15m", "30m", "1h", "2h", "4h", "6h", "12h", "1d"],
  bybit: ["5m", "15m", "30m", "1h", "4h", "1d"],
  okx: ["5m", "15m", "30m", "1h", "2h", "4h", "6h", "12h", "1d", "1w"],
};

/** Page size the venue serves for one request of this kind. */
const PAGE: Partial<Record<Venue, number>> = { binance: 500, bybit: 200, okx: 100, deribit: 1000 };

const FUNDING_STEP = 8 * 3_600_000;
const MAX_POINTS = 5000;

function fetcherFor(kind: SeriesKind, c: VenueConnector): Fetch | undefined {
  switch (kind) {
    case "oi":
      return c.fetchOpenInterest?.bind(c);
    case "funding":
      return c.fetchFunding ? (inst, _res, end, limit) => c.fetchFunding!(inst, end, limit) : undefined;
    case "lsr":
      return c.fetchLongShortRatio?.bind(c);
    case "index":
      return c.fetchIndexPrice?.bind(c);
    case "premium":
      return c.fetchPremiumIndex?.bind(c);
    case "taker":
      return c.fetchTakerBuyVolume?.bind(c);
  }
}

/** The resolution actually requested from the venue for a chart resolution. */
export function seriesResolution(kind: SeriesKind, venue: Venue, res: Resolution): Resolution {
  if (kind === "funding") return "8h" as Resolution; // key only; funding is event-based
  if (kind !== "oi" && kind !== "lsr") return res;
  const allowed = STAT_RES[venue] ?? ["1h"];
  const ms = RESOLUTION_MS[res];
  let best = allowed[0];
  for (const r of allowed) if (RESOLUTION_MS[r] <= ms) best = r;
  return best;
}

const stepOf = (kind: SeriesKind, sres: Resolution) => (kind === "funding" ? FUNDING_STEP : RESOLUTION_MS[sres]);

function getFloor(key: string): number | null {
  const row = db().prepare("SELECT value FROM kv WHERE key = ? AND updated > ?").get(`series-floor:${key}`, Date.now() - 3_600_000) as
    | { value: string }
    | undefined;
  return row ? Number(row.value) : null;
}
function setFloor(key: string, t: number) {
  db().prepare("INSERT OR REPLACE INTO kv (key, value, updated) VALUES (?, ?, ?)").run(`series-floor:${key}`, String(t), Date.now());
}

export interface SeriesQuery {
  kind: SeriesKind;
  instrumentId: string;
  res: Resolution;
  end: number;
  /** Either a start time or a point count. */
  start?: number;
  limit?: number;
}

export async function backfillSeries(q: SeriesQuery): Promise<BackfillResponse<SeriesPoint> & { unsupported?: boolean }> {
  const inst = await resolveInstrument(q.instrumentId);
  if (!inst) throw new Error(`unknown instrument ${q.instrumentId}`);
  const conn = CONNECTORS[inst.venue]!;
  const fetcher = fetcherFor(q.kind, conn);
  if (!fetcher || (q.kind === "funding" && inst.kind !== "perp")) {
    return { instrumentId: inst.id, resolution: q.res, data: [], hasMore: false, source: inst.venue, unsupported: true };
  }

  const sres = seriesResolution(q.kind, inst.venue, q.res);
  const step = stepOf(q.kind, sres);
  // Market panels normalize OI to USD. Chart connectors may report base units.
  const key = `${q.kind === "oi" ? "chart:oi" : q.kind}:${inst.id}:${sres}`;
  const now = Date.now();
  const end = Math.min(q.end, now + step);
  let start = q.start ?? end - step * (q.limit ?? 500);
  let truncated = false;
  if ((end - start) / step > MAX_POINTS) {
    start = end - step * MAX_POINTS;
    truncated = true;
  }
  const floor = getFloor(key);
  const effStart = floor != null ? Math.max(start, floor) : start;
  const liveCutoff = now - step; // never cache points this recent
  const tol = q.kind === "funding" ? step * 1.5 : step;

  const select = () =>
    db().prepare("SELECT time, value FROM series WHERE key = ? AND time >= ? AND time < ? ORDER BY time")
      .all(key, start, end) as SeriesPoint[];

  let rows = select();
  const first = rows[0]?.time;
  const last = rows.at(-1)?.time;
  const headOk = last != null && last >= Math.min(end, liveCutoff) - tol && end <= liveCutoff;
  const tailOk = first != null && first < effStart + tol;
  // Event series (funding) have irregular spacing; trust the tail/head checks.
  const denseOk =
    q.kind === "funding" || rows.every((point, i) => !i || point.time - rows[i - 1].time === step);

  const hasMoreOf = () => truncated || floor == null || start > floor;

  if (rows.length && tailOk && headOk && denseOk) {
    return { instrumentId: inst.id, resolution: sres, data: rows, hasMore: hasMoreOf(), source: "cache" };
  }

  // Fetch from the venue, newest to oldest. When the cached block is dense and
  // reaches back far enough, only the missing head is fetched.
  const stopAt = tailOk && denseOk && last != null ? last : effStart;
  const page = Math.min(PAGE[inst.venue] ?? 200, MAX_POINTS);
  const out: SeriesPoint[] = [];
  let cursor = end;
  let exhaustedAt: number | null = null;
  for (let i = 0; i < 40 && cursor > stopAt; i++) {
    let batch: SeriesPoint[];
    try {
      batch = await fetcher(inst, sres, cursor, page);
    } catch (e) {
      // Venues reject requests past their history window (Binance OI: 30 days).
      // Old cursor → treat as end of history for this response (not persisted,
      // so a transient error never hides history for good). Recent → real error.
      if (i === 0 && !rows.length && now - cursor < 20 * 86_400_000) throw e;
      if (!out.length && !rows.length) {
        return { instrumentId: inst.id, resolution: sres, data: [], hasMore: false, source: inst.venue };
      }
      break;
    }
    const older = batch.filter((p) => p.time < cursor && Number.isFinite(p.value));
    if (!older.length) {
      exhaustedAt = cursor;
      break;
    }
    out.unshift(...older);
    cursor = Math.min(...older.map((point) => point.time));
  }

  const ins = db().prepare("INSERT OR REPLACE INTO series (key, time, value) VALUES (?, ?, ?)");
  db().transaction((list: SeriesPoint[]) => {
    for (const p of list) if (p.time < liveCutoff) ins.run(key, p.time, p.value);
  })(out);
  if (out.length && exhaustedAt != null && exhaustedAt > start) setFloor(key, exhaustedAt);

  // Merge cache + fresh (fresh wins), clipped to the window.
  const merged = new Map<number, number>();
  for (const p of rows) merged.set(p.time, p.value);
  for (const p of out) merged.set(p.time, p.value);
  rows = [...merged.entries()]
    .filter(([t]) => t >= start && t < end)
    .sort((a, b) => a[0] - b[0])
    .map(([time, value]) => ({ time, value }));

  const newFloor = getFloor(key);
  return {
    instrumentId: inst.id,
    resolution: sres,
    data: rows,
    hasMore: exhaustedAt == null && (truncated || newFloor == null || start > newFloor),
    source: inst.venue,
  };
}
