"use client";

import { RESOLUTION_MS, type BackfillResponse, type Candle, type Resolution, type SeriesPoint } from "@/core/types";

/**
 * Client cache for backfilled series used by chart indicators (OI, funding,
 * long/short, index, premium, taker volume) and compare overlays ("close").
 *
 * `ensureSeries(kind, instrument, res, from)` resolves once history reaches
 * back to `from` (or the venue runs out), paging older data from
 * `/api/backfill/*` as the chart scrolls back. The newest points are refreshed
 * in the background every HEAD_TTL; listeners are told so indicators recalc.
 */
type ChartPoint = SeriesPoint & { short?: number };
export type SeriesKind = "liquidations" | "oi" | "funding" | "lsr" | "index" | "premium" | "taker" | "close";

interface Entry {
  points: ChartPoint[];
  oldest: number; // oldest time requested so far (inclusive window start)
  requestedFrom?: number;
  exhausted: boolean;
  unsupported: boolean;
  headAt: number;
  chain: Promise<unknown>;
  headLoading: boolean;
}

const HEAD_TTL = 30_000;
const MAX_PAGES = 12;
const entries = new Map<string, Entry>();
const listeners = new Map<string, Set<() => void>>();

const keyOf = (kind: SeriesKind, inst: string, res: Resolution) => `${kind}|${inst}|${res}`;

export function subscribeSeries(kind: SeriesKind, inst: string, res: Resolution, fn: () => void) {
  const k = keyOf(kind, inst, res);
  if (!listeners.has(k)) listeners.set(k, new Set());
  listeners.get(k)!.add(fn);
  return () => {
    listeners.get(k)?.delete(fn);
  };
}

function merge(a: ChartPoint[], b: ChartPoint[]) {
  if (!a.length) return b;
  if (!b.length) return a;
  const m = new Map<number, ChartPoint>();
  for (const p of a) m.set(p.time, p);
  for (const p of b) m.set(p.time, p);
  return [...m.values()].sort((x, y) => x.time - y.time);
}

async function fetchPage(kind: SeriesKind, inst: string, res: Resolution, end: number, start: number) {
  const step = RESOLUTION_MS[res];
  if (kind === "close") {
    const limit = Math.min(1500, Math.max(50, Math.ceil((end - start) / step) + 2));
    const qs = new URLSearchParams({ instrument: inst, res, end: String(end), limit: String(limit) });
    const r = await fetch(`/api/backfill/klines?${qs}`);
    if (!r.ok) throw new Error(`klines ${r.status}`);
    const b = (await r.json()) as BackfillResponse<Candle>;
    return { data: b.data.map((c) => ({ time: c.time, value: c.close })), hasMore: b.hasMore && b.data.length > 0, unsupported: false };
  }
  const qs = new URLSearchParams({ instrument: inst, res, end: String(end), start: String(start) });
  const r = await fetch(`/api/backfill/${kind}?${qs}`);
  if (!r.ok) throw new Error(`${kind} ${r.status}`);
  if (kind === "liquidations") {
    const b = await r.json() as BackfillResponse<{ time: number; long: number; short: number }> & { unsupported?: boolean };
    return { data: b.data.map(({time, long, short}) => ({time, value: long, short})), hasMore: b.hasMore, unsupported: !!b.unsupported };
  }
  const b = (await r.json()) as BackfillResponse<SeriesPoint> & { unsupported?: boolean };
  return { data: b.data, hasMore: b.hasMore, unsupported: !!b.unsupported };
}

function entry(k: string): Entry {
  let e = entries.get(k);
  if (!e) {
    e = { points: [], oldest: Infinity, exhausted: false, unsupported: false, headAt: 0, chain: Promise.resolve(), headLoading: false };
    entries.set(k, e);
  }
  return e;
}

/** Load history back to `from`; resolves with the cached points (ascending). */
export function ensureSeries(kind: SeriesKind, inst: string, res: Resolution, from: number): Promise<ChartPoint[]> {
  const k = keyOf(kind, inst, res);
  const e = entry(k);
  const step = RESOLUTION_MS[res];
  const run = async () => {
    if (e.unsupported) return e.points;
    if (e.oldest === Infinity) {
      const now = Date.now();
      const p = await fetchPage(kind, inst, res, now + step, from);
      e.points = merge(e.points, p.data);
      e.oldest = p.data[0]?.time ?? from;
      e.exhausted = !p.hasMore;
      e.unsupported = p.unsupported;
      e.headAt = now;
    }
    // OKX supplies event pages rather than candles. Bound the initial load so
    // a busy market does not block rendering on dozens of serial requests.
    const eventPages = kind === "liquidations" && inst.startsWith("okx:");
    const pages = eventPages ? Number(e.requestedFrom != null && from < e.requestedFrom) : MAX_PAGES;
    e.requestedFrom = Math.min(e.requestedFrom ?? Infinity, from);
    for (let i = 0; i < pages && !e.exhausted && e.oldest > from + step; i++) {
      const p = await fetchPage(kind, inst, res, e.oldest, from);
      const older = p.data.filter((x) => x.time < e.oldest);
      e.points = merge(older, e.points);
      if (!older.length || !p.hasMore) e.exhausted = true;
      else e.oldest = older[0].time;
    }
    return e.points;
  };
  const next = e.chain.then(run, run);
  e.chain = next.catch(() => undefined);
  void next.then(() => maybeRefreshHead(kind, inst, res)).catch(() => undefined);
  return next;
}

/** Synchronous read of whatever is cached. */
export function cachedSeries(kind: SeriesKind, inst: string, res: Resolution) {
  return entries.get(keyOf(kind, inst, res))?.points ?? [];
}

export function isUnsupported(kind: SeriesKind, inst: string, res: Resolution) {
  return !!entries.get(keyOf(kind, inst, res))?.unsupported;
}

function maybeRefreshHead(kind: SeriesKind, inst: string, res: Resolution) {
  const k = keyOf(kind, inst, res);
  const e = entries.get(k);
  if (!e || e.unsupported || e.headLoading || Date.now() - e.headAt < HEAD_TTL) return;
  e.headLoading = true;
  const step = RESOLUTION_MS[res];
  const last = e.points.at(-1)?.time ?? Date.now() - step * 50;
  const now = Date.now();
  fetchPage(kind, inst, res, now + step, last - step * 2)
    .then((p) => {
      e.points = merge(e.points, p.data);
      e.headAt = Date.now();
      listeners.get(k)?.forEach((fn) => fn());
    })
    .catch(() => {
      e.headAt = Date.now(); // back off for a TTL
    })
    .finally(() => {
      e.headLoading = false;
    });
}

/** Called periodically by charts so live indicator values keep moving. */
export function refreshHeads() {
  for (const k of entries.keys()) {
    if (!listeners.get(k)?.size) continue;
    const [kind, inst, res] = k.split("|") as [SeriesKind, string, Resolution];
    maybeRefreshHead(kind, inst, res);
  }
}
