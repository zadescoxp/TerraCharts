/**
 * Small, allocation-light series helpers for indicator calcs. Inputs and
 * outputs are plain number arrays; "no value yet" is NaN.
 */
import type { KLineData } from "klinecharts";

export const nan = (n: number) => new Array<number>(n).fill(NaN);
export const ok = (v: number) => Number.isFinite(v);

export function sma(src: number[], len: number): number[] {
  const out = nan(src.length);
  let sum = 0;
  let count = 0;
  for (let i = 0; i < src.length; i++) {
    const v = src[i];
    if (ok(v)) {
      sum += v;
      count++;
    }
    if (i >= len) {
      const old = src[i - len];
      if (ok(old)) {
        sum -= old;
        count--;
      }
    }
    if (i >= len - 1 && count === len) out[i] = sum / len;
  }
  return out;
}

export function ema(src: number[], len: number): number[] {
  const out = nan(src.length);
  const k = 2 / (len + 1);
  let prev = NaN;
  let seed = 0;
  let n = 0;
  for (let i = 0; i < src.length; i++) {
    const v = src[i];
    if (!ok(v)) continue;
    if (!ok(prev)) {
      seed += v;
      n++;
      if (n === len) {
        prev = seed / len;
        out[i] = prev;
      }
      continue;
    }
    prev = v * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** Wilder's smoothing (RMA). */
export function rma(src: number[], len: number): number[] {
  const out = nan(src.length);
  let prev = NaN;
  let seed = 0;
  let n = 0;
  for (let i = 0; i < src.length; i++) {
    const v = src[i];
    if (!ok(v)) continue;
    if (!ok(prev)) {
      seed += v;
      n++;
      if (n === len) {
        prev = seed / len;
        out[i] = prev;
      }
      continue;
    }
    prev = (prev * (len - 1) + v) / len;
    out[i] = prev;
  }
  return out;
}

export function wma(src: number[], len: number): number[] {
  const out = nan(src.length);
  const denom = (len * (len + 1)) / 2;
  for (let i = len - 1; i < src.length; i++) {
    let s = 0;
    let bad = false;
    for (let j = 0; j < len; j++) {
      const v = src[i - j];
      if (!ok(v)) {
        bad = true;
        break;
      }
      s += v * (len - j);
    }
    if (!bad) out[i] = s / denom;
  }
  return out;
}

export function hma(src: number[], len: number): number[] {
  const half = wma(src, Math.max(1, Math.floor(len / 2)));
  const full = wma(src, len);
  const diff = half.map((h, i) => 2 * h - full[i]);
  return wma(diff, Math.max(1, Math.round(Math.sqrt(len))));
}

export function stdev(src: number[], len: number): number[] {
  const mean = sma(src, len);
  const out = nan(src.length);
  for (let i = len - 1; i < src.length; i++) {
    if (!ok(mean[i])) continue;
    let s = 0;
    for (let j = 0; j < len; j++) s += (src[i - j] - mean[i]) ** 2;
    out[i] = Math.sqrt(s / len);
  }
  return out;
}

export function highest(src: number[], len: number): number[] {
  const out = nan(src.length);
  for (let i = len - 1; i < src.length; i++) {
    let m = -Infinity;
    for (let j = 0; j < len; j++) m = Math.max(m, src[i - j]);
    out[i] = m;
  }
  return out;
}

export function lowest(src: number[], len: number): number[] {
  const out = nan(src.length);
  for (let i = len - 1; i < src.length; i++) {
    let m = Infinity;
    for (let j = 0; j < len; j++) m = Math.min(m, src[i - j]);
    out[i] = m;
  }
  return out;
}

export function trueRange(d: KLineData[]): number[] {
  return d.map((k, i) =>
    i === 0 ? k.high - k.low : Math.max(k.high - k.low, Math.abs(k.high - d[i - 1].close), Math.abs(k.low - d[i - 1].close)),
  );
}

export const atr = (d: KLineData[], len: number) => rma(trueRange(d), len);

export function rsi(src: number[], len: number): number[] {
  const up = nan(src.length);
  const dn = nan(src.length);
  for (let i = 1; i < src.length; i++) {
    const ch = src[i] - src[i - 1];
    up[i] = Math.max(ch, 0);
    dn[i] = Math.max(-ch, 0);
  }
  const au = rma(up, len);
  const ad = rma(dn, len);
  return au.map((u, i) => (ok(u) && ok(ad[i]) ? (ad[i] === 0 ? 100 : 100 - 100 / (1 + u / ad[i])) : NaN));
}

/** Convert a number array to an indicator result value (null for NaN). */
export const v = (x: number) => (ok(x) ? x : undefined);

/** As-of join: for every bar, the latest point with time < bar end. Points sorted ascending. */
export function asOf(
  bars: KLineData[],
  points: { time: number; value: number }[],
  barMs: number,
  maxAgeMs = Infinity,
): number[] {
  const out = nan(bars.length);
  let j = 0;
  let last = NaN;
  let lastT = -Infinity;
  for (let i = 0; i < bars.length; i++) {
    const end = bars[i].timestamp + barMs;
    while (j < points.length && points[j].time < end) {
      last = points[j].value;
      lastT = points[j].time;
      j++;
    }
    if (ok(last) && end - lastT <= maxAgeMs) out[i] = last;
  }
  return out;
}

/** Exact join on bar open time. */
export function exact(bars: KLineData[], points: { time: number; value: number }[]): number[] {
  const m = new Map<number, number>();
  for (const p of points) m.set(p.time, p.value);
  return bars.map((b) => m.get(b.timestamp) ?? NaN);
}
