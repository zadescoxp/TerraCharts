import type { Candle, Resolution } from "@/core/types";

/** Alert rules, free of browser code so they can be tested. */
export type AlertMetric = "price" | "change24h" | "funding";

export interface Alert {
  id: string;
  instrumentId: string;
  /** Market name to show before instruments load, e.g. "BTC-PERP". */
  label: string;
  metric: AlertMetric;
  op: "above" | "below";
  /** Price in quote currency; change and funding as fractions (0.05 = 5%). */
  value: number;
  /** Alert every time the level is reached, not just once. */
  repeat: boolean;
  note: string;
  status: "active" | "paused" | "done";
  /** False after a repeating alert fires, until the market moves back. */
  armed: boolean;
  createdAt: number;
  /** Last change. An active alert has not fired since this moment. */
  updatedAt: number;
  firedAt?: number;
  firedValue?: number;
  seen?: boolean;
  /** Kept for a while so other devices learn about the removal. */
  deleted?: boolean;
}

export const MAX_ALERTS = 50;
const KEEP_DELETED_MS = 30 * 864e5;

export const holds = (a: Pick<Alert, "op" | "value">, v: number) => (a.op === "above" ? v >= a.value : v <= a.value);

/** How far back the market must move before a repeating alert can fire again. */
function backedOff(a: Alert, v: number) {
  const gap = a.metric === "price" ? Math.abs(a.value) * 0.001 : a.metric === "funding" ? 0.00001 : 0.001;
  return a.op === "above" ? v < a.value - gap : v > a.value + gap;
}

export function fire(a: Alert, value: number, at: number, now: number): Alert {
  return { ...a, status: a.repeat ? "active" : "done", armed: false, firedAt: at, firedValue: value, seen: false, updatedAt: now };
}

/** Apply a new reading. Returns the changed alert, or null when nothing changed. */
export function step(a: Alert, v: number, now: number): Alert | null {
  if (a.deleted || a.status !== "active" || !Number.isFinite(v)) return null;
  if (!a.armed) return backedOff(a, v) ? { ...a, armed: true, updatedAt: now } : null;
  return holds(a, v) ? fire(a, v, now, now) : null;
}

/** First bar that opened after `since` and reached the level. */
export function reachedIn(a: Alert, bars: Candle[], since: number): Candle | undefined {
  return bars.find((b) => b.time >= since && holds(a, a.op === "above" ? b.high : b.low));
}

/** Finest candles that cover a span within one 1,000-bar request. */
export function resolutionFor(span: number): Resolution {
  const options: [Resolution, number][] = [["1m", 6e4], ["5m", 3e5], ["15m", 9e5], ["1h", 36e5], ["4h", 144e5]];
  return options.find(([, ms]) => span / ms < 990)?.[0] ?? "1d";
}

export function mergeAlerts(a: Alert[], b: Alert[], now = Date.now()): Alert[] {
  const byId = new Map(a.map((x) => [x.id, x]));
  for (const x of b) if (!byId.has(x.id) || x.updatedAt > byId.get(x.id)!.updatedAt) byId.set(x.id, x);
  return [...byId.values()]
    .filter((x) => !x.deleted || now - x.updatedAt < KEEP_DELETED_MS)
    .sort((x, y) => y.createdAt - x.createdAt || (x.id < y.id ? -1 : 1));
}

export function parseAlerts(v: unknown): Alert[] | null {
  if (!Array.isArray(v)) return null;
  return v.filter(
    (a): a is Alert =>
      !!a && typeof a === "object" &&
      [a.id, a.instrumentId, a.label, a.note].every((s) => typeof s === "string") &&
      ["price", "change24h", "funding"].includes(a.metric) &&
      ["above", "below"].includes(a.op) &&
      ["active", "paused", "done"].includes(a.status) &&
      [a.value, a.createdAt, a.updatedAt].every((n) => Number.isFinite(n)),
  );
}

export function describe(a: Pick<Alert, "metric" | "op" | "value">, price: (v: number) => string, past = false) {
  if (a.metric === "price") return `Price ${past ? (a.op === "above" ? "rose" : "fell") : a.op === "above" ? "rises" : "falls"} to ${price(a.value)}`;
  const digits = a.metric === "funding" ? 4 : 2;
  return `${a.metric === "funding" ? "Funding" : "24h change"} ${past ? "went" : "goes"} ${a.op} ${+(a.value * 100).toFixed(digits)}%`;
}
