"use client";

import {
  registerIndicator,
  type Indicator,
  type IndicatorTemplate,
  type KLineData,
} from "klinecharts";
import { RESOLUTION_MS, type Resolution } from "@/core/types";
import {
  asOf, atr, ema, exact, hma, highest, lowest, nan, ok, rma, rsi, sma, stdev, trueRange, v,
} from "./math";
import { ensureSeries, type SeriesKind } from "./series-client";
import { COLORS } from "./palette";

import { INDICATOR_BY_NAME } from "./catalog";
export * from "./catalog";

// ---------------------------------------------------------------------------
// Custom indicator registrations
// ---------------------------------------------------------------------------

type R = Record<string, number | undefined>;
const series = (d: KLineData[], f: (k: KLineData) => number) => d.map(f);
const close = (d: KLineData[]) => series(d, (k) => k.close);
const UP = COLORS.up;
const DOWN = COLORS.down;

/** Recalculate whenever calcParams or extendData change (data refresh bumps extendData.v). */
const recalcOnExtend = (prev: Indicator<any, any, any>, cur: Indicator<any, any, any>) => {
  const calc =
    JSON.stringify(prev.calcParams) !== JSON.stringify(cur.calcParams) ||
    JSON.stringify(prev.extendData) !== JSON.stringify(cur.extendData) ||
    JSON.stringify(prev.figures) !== JSON.stringify(cur.figures);
  return { calc, draw: true };
};

function reg<C = number>(t: IndicatorTemplate<R, C, any>) {
  registerIndicator(t as IndicatorTemplate<unknown, unknown, unknown>);
}

const line = (key: string, title: string) => ({ key, title: `${title}: `, type: "line" });

reg({
  name: "HMA",
  shortName: "HMA",
  series: "price",
  precision: 2,
  calcParams: [21],
  figures: [line("hma", "HMA")],
  calc: (d, ind) => hma(close(d), ind.calcParams[0]).map((x) => ({ hma: v(x) })),
});

reg({
  name: "VWAP",
  shortName: "VWAP",
  series: "price",
  calcParams: [0, 1],
  figures: [line("vwap", "VWAP"), line("up", "+σ"), line("dn", "−σ")],
  styles: { lines: [{ color: COLORS.terra, size: 1.5 }, { color: "rgba(26,124,255,0.45)", style: "dashed" as never }, { color: "rgba(26,124,255,0.45)" }] } as never,
  calc: (d, ind) => {
    const [mode, k] = ind.calcParams;
    let pv = 0, vol = 0, pv2 = 0, period = -1;
    return d.map((b) => {
      const day = Math.floor(b.timestamp / 86_400_000);
      const p = mode === 1 ? Math.floor((day + 3) / 7) : day; // weeks start Monday
      if (p !== period) {
        period = p;
        pv = vol = pv2 = 0;
      }
      const tp = (b.high + b.low + b.close) / 3;
      const vv = b.volume ?? 0;
      pv += tp * vv;
      pv2 += tp * tp * vv;
      vol += vv;
      if (!vol) return {};
      const vw = pv / vol;
      const sd = Math.sqrt(Math.max(0, pv2 / vol - vw * vw));
      return k > 0 ? { vwap: vw, up: vw + k * sd, dn: vw - k * sd } : { vwap: vw };
    });
  },
});

reg({
  name: "SUPERTREND",
  shortName: "Supertrend",
  series: "price",
  calcParams: [10, 3],
  figures: [
    { key: "up", title: "Up: ", type: "line", styles: () => ({ color: UP }) },
    { key: "dn", title: "Down: ", type: "line", styles: () => ({ color: DOWN }) },
  ],
  calc: (d, ind) => {
    const [len, mult] = ind.calcParams;
    const a = atr(d, len);
    const out: R[] = [];
    let fu = NaN, fl = NaN, trend = 1;
    for (let i = 0; i < d.length; i++) {
      const b = d[i];
      if (!ok(a[i])) {
        out.push({});
        continue;
      }
      const hl2 = (b.high + b.low) / 2;
      const bu = hl2 + mult * a[i];
      const bl = hl2 - mult * a[i];
      const pc = d[i - 1]?.close ?? b.close;
      fu = !ok(fu) || bu < fu || pc > fu ? bu : fu;
      fl = !ok(fl) || bl > fl || pc < fl ? bl : fl;
      if (trend === 1 && b.close < fl) trend = -1;
      else if (trend === -1 && b.close > fu) trend = 1;
      out.push(trend === 1 ? { up: fl } : { dn: fu });
    }
    // bridge the flip bar so lines connect
    for (let i = 1; i < out.length; i++) {
      if (out[i].up !== undefined && out[i - 1].dn !== undefined) out[i - 1].up = out[i - 1].dn;
      if (out[i].dn !== undefined && out[i - 1].up !== undefined) out[i - 1].dn = out[i - 1].up;
    }
    return out;
  },
});

reg({
  name: "ICHIMOKU",
  shortName: "Ichimoku",
  series: "price",
  calcParams: [9, 26, 52, 26],
  figures: [line("tenkan", "Tenkan"), line("kijun", "Kijun"), line("spanA", "Span A"), line("spanB", "Span B"), line("chikou", "Chikou")],
  styles: { lines: [{ color: COLORS.teal }, { color: COLORS.terra }, { color: "rgba(34,197,139,0.7)" }, { color: "rgba(244,71,95,0.7)" }, { color: COLORS.violet }] } as never,
  calc: (d, ind) => {
    const [t, k, sb, disp] = ind.calcParams;
    const h = series(d, (b) => b.high), l = series(d, (b) => b.low);
    const mid = (n: number) => {
      const hh = highest(h, n), ll = lowest(l, n);
      return hh.map((x, i) => (x + ll[i]) / 2);
    };
    const tenkan = mid(t), kijun = mid(k), spanB = mid(sb);
    return d.map((b, i) => {
      const j = i - disp;
      return {
        tenkan: v(tenkan[i]),
        kijun: v(kijun[i]),
        spanA: j >= 0 ? v((tenkan[j] + kijun[j]) / 2) : undefined,
        spanB: j >= 0 ? v(spanB[j]) : undefined,
        chikou: i + disp < d.length ? d[i + disp].close : undefined,
      };
    });
  },
  draw: ({ ctx, chart, indicator, xAxis, yAxis }) => {
    // Kumo fill between span A and span B for the visible range.
    const { from, to } = chart.getVisibleRange();
    const res = indicator.result as R[];
    let seg: { x: number; a: number; b: number }[] = [];
    const flush = () => {
      if (seg.length > 1) {
        const bull = seg[Math.floor(seg.length / 2)].a >= seg[Math.floor(seg.length / 2)].b;
        ctx.fillStyle = bull ? "rgba(34,197,139,0.09)" : "rgba(244,71,95,0.09)";
        ctx.beginPath();
        seg.forEach((p, i) => (i ? ctx.lineTo(p.x, yAxis.convertToPixel(p.a)) : ctx.moveTo(p.x, yAxis.convertToPixel(p.a))));
        for (let i = seg.length - 1; i >= 0; i--) ctx.lineTo(seg[i].x, yAxis.convertToPixel(seg[i].b));
        ctx.closePath();
        ctx.fill();
      }
      seg = [];
    };
    let prevBull: boolean | null = null;
    for (let i = Math.max(0, from - 1); i < Math.min(res.length, to + 1); i++) {
      const r = res[i];
      if (r?.spanA === undefined || r.spanB === undefined) {
        flush();
        continue;
      }
      const bull = r.spanA >= r.spanB;
      const p = { x: xAxis.convertToPixel(i), a: r.spanA, b: r.spanB };
      if (prevBull !== null && bull !== prevBull) {
        seg.push(p);
        flush();
      }
      seg.push(p);
      prevBull = bull;
    }
    flush();
    return false;
  },
});

reg({
  name: "KELTNER",
  shortName: "KC",
  series: "price",
  calcParams: [20, 2, 10],
  figures: [line("up", "Upper"), line("mid", "Basis"), line("dn", "Lower")],
  styles: { lines: [{ color: COLORS.teal }, { color: COLORS.terra }, { color: COLORS.teal }] } as never,
  calc: (d, ind) => {
    const [len, k, al] = ind.calcParams;
    const m = ema(close(d), len), a = atr(d, al);
    return m.map((x, i) => ({ up: v(x + k * a[i]), mid: v(x), dn: v(x - k * a[i]) }));
  },
});

reg({
  name: "DONCHIAN",
  shortName: "DC",
  series: "price",
  calcParams: [20],
  figures: [line("up", "Upper"), line("mid", "Basis"), line("dn", "Lower")],
  styles: { lines: [{ color: COLORS.teal }, { color: COLORS.amber }, { color: COLORS.teal }] } as never,
  calc: (d, ind) => {
    const n = ind.calcParams[0];
    const hh = highest(series(d, (b) => b.high), n), ll = lowest(series(d, (b) => b.low), n);
    return hh.map((x, i) => ({ up: v(x), mid: v((x + ll[i]) / 2), dn: v(ll[i]) }));
  },
});

reg({
  name: "ATR",
  shortName: "ATR",
  calcParams: [14],
  figures: [line("atr", "ATR")],
  calc: (d, ind) => atr(d, ind.calcParams[0]).map((x) => ({ atr: v(x) })),
});

reg({
  name: "ADX",
  shortName: "ADX",
  calcParams: [14],
  figures: [line("adx", "ADX"), line("pdi", "+DI"), line("mdi", "−DI")],
  styles: { lines: [{ color: COLORS.amber }, { color: UP }, { color: DOWN }] } as never,
  calc: (d, ind) => {
    const n = ind.calcParams[0];
    const pdm = nan(d.length), mdm = nan(d.length);
    for (let i = 1; i < d.length; i++) {
      const up = d[i].high - d[i - 1].high, dn = d[i - 1].low - d[i].low;
      pdm[i] = up > dn && up > 0 ? up : 0;
      mdm[i] = dn > up && dn > 0 ? dn : 0;
    }
    const tr = rma(trueRange(d), n), sp = rma(pdm, n), sm = rma(mdm, n);
    const pdi = sp.map((x, i) => (100 * x) / tr[i]), mdi = sm.map((x, i) => (100 * x) / tr[i]);
    const dx = pdi.map((p, i) => (100 * Math.abs(p - mdi[i])) / Math.max(1e-12, p + mdi[i]));
    const adx = rma(dx, n);
    return d.map((_, i) => ({ adx: v(adx[i]), pdi: v(pdi[i]), mdi: v(mdi[i]) }));
  },
});

reg({
  name: "STOCHRSI",
  shortName: "StochRSI",
  calcParams: [14, 14, 3, 3],
  minValue: 0,
  maxValue: 100,
  figures: [line("k", "K"), line("d", "D")],
  styles: { lines: [{ color: COLORS.teal }, { color: COLORS.terra }] } as never,
  calc: (d, ind) => {
    const [rl, sl, ks, ds] = ind.calcParams;
    const r = rsi(close(d), rl);
    const hh = highest(r, sl), ll = lowest(r, sl);
    const st = r.map((x, i) => (ok(hh[i]) && hh[i] !== ll[i] ? (100 * (x - ll[i])) / (hh[i] - ll[i]) : ok(hh[i]) ? 50 : NaN));
    const k = sma(st, ks), dd = sma(k, ds);
    return k.map((x, i) => ({ k: v(x), d: v(dd[i]) }));
  },
});

reg({
  name: "ZIGZAG",
  shortName: "ZigZag",
  series: "price",
  calcParams: [3],
  figures: [],
  calc: (d, ind) => {
    const dev = ind.calcParams[0] / 100;
    const out: R[] = d.map(() => ({}));
    if (!d.length) return out;
    let trend = 0;
    let hiV = d[0].high, loV = d[0].low, hiI = 0, loI = 0;
    let extI = 0, extV = d[0].close;
    for (let i = 1; i < d.length; i++) {
      const b = d[i];
      if (trend === 0) {
        if (b.high > hiV) { hiV = b.high; hiI = i; }
        if (b.low < loV) { loV = b.low; loI = i; }
        if (hiV >= loV * (1 + dev)) {
          if (hiI > loI) { out[loI].zz = loV; trend = 1; extI = hiI; extV = hiV; }
          else { out[hiI].zz = hiV; trend = -1; extI = loI; extV = loV; }
        }
      } else if (trend === 1) {
        if (b.high > extV) { extV = b.high; extI = i; }
        else if (b.low <= extV * (1 - dev)) { out[extI].zz = extV; trend = -1; extI = i; extV = b.low; }
      } else {
        if (b.low < extV) { extV = b.low; extI = i; }
        else if (b.high >= extV * (1 + dev)) { out[extI].zz = extV; trend = 1; extI = i; extV = b.high; }
      }
    }
    if (trend !== 0) out[extI].zz = extV; // live leg
    return out;
  },
  draw: ({ ctx, chart, indicator, xAxis, yAxis }) => {
    const res = indicator.result as R[];
    const { from, to } = chart.getVisibleRange();
    const color = (indicator.styles?.lines?.[0] as { color?: string } | undefined)?.color ?? COLORS.amber;
    // find pivot just before the visible range so the first leg is drawn
    let start = from;
    while (start > 0 && res[start]?.zz === undefined) start--;
    let end = Math.min(res.length - 1, to);
    while (end < res.length - 1 && res[end]?.zz === undefined) end++;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    let first = true;
    for (let i = start; i <= end; i++) {
      const z = res[i]?.zz;
      if (z === undefined) continue;
      const x = xAxis.convertToPixel(i), y = yAxis.convertToPixel(z);
      if (first) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
      first = false;
    }
    ctx.stroke();
    return false;
  },
});

reg({
  name: "PIVOTS",
  shortName: "Pivots",
  series: "price",
  calcParams: [0],
  figures: [],
  calc: (d, ind) => {
    const week = ind.calcParams[0] === 1;
    const periodOf = (t: number) => {
      const day = Math.floor(t / 86_400_000);
      return week ? Math.floor((day + 3) / 7) : day;
    };
    const out: R[] = [];
    let cur = -1, h = -Infinity, l = Infinity, c = NaN;
    let lv: R = {};
    for (const b of d) {
      const p = periodOf(b.timestamp);
      if (p !== cur) {
        if (cur !== -1 && ok(c)) {
          const P = (h + l + c) / 3;
          lv = { P, R1: 2 * P - l, S1: 2 * P - h, R2: P + (h - l), S2: P - (h - l), R3: h + 2 * (P - l), S3: l - 2 * (h - P), period: p };
        }
        cur = p;
        h = -Infinity;
        l = Infinity;
      }
      h = Math.max(h, b.high);
      l = Math.min(l, b.low);
      c = b.close;
      out.push(lv);
    }
    return out;
  },
  draw: ({ ctx, chart, indicator, xAxis, yAxis, bounding }) => {
    const res = indicator.result as R[];
    const { from, to } = chart.getVisibleRange();
    const keys = ["R3", "R2", "R1", "P", "S1", "S2", "S3"] as const;
    const col = (k: string) => (k === "P" ? COLORS.amber : k.startsWith("R") ? "rgba(244,71,95,0.75)" : "rgba(34,197,139,0.75)");
    ctx.font = "10px Host Grotesk, ui-sans-serif";
    ctx.textBaseline = "bottom";
    let i = Math.max(0, from);
    const last = Math.min(res.length - 1, to);
    while (i <= last) {
      const r = res[i];
      let j = i;
      while (j + 1 <= last && res[j + 1]?.period === r?.period) j++;
      if (r?.P !== undefined) {
        const x0 = xAxis.convertToPixel(i) - 2, x1 = Math.min(bounding.width, xAxis.convertToPixel(j) + 2);
        for (const k of keys) {
          const y = Math.round(yAxis.convertToPixel(r[k]!)) + 0.5;
          ctx.strokeStyle = col(k);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x0, y);
          ctx.lineTo(x1, y);
          ctx.stroke();
          if (x1 - x0 > 30) {
            ctx.fillStyle = col(k);
            ctx.fillText(k, x0 + 3, y - 1);
          }
        }
      }
      i = j + 1;
    }
    return false;
  },
});

reg({
  name: "VPVR",
  shortName: "VPVR",
  series: "price",
  calcParams: [24, 70, 25],
  figures: [],
  calc: (d) => d.map(() => ({})),
  draw: ({ ctx, chart, indicator, yAxis, bounding }) => {
    const [rowsN, vaPct, widthPct] = indicator.calcParams as number[];
    const data = chart.getDataList();
    const { from, to } = chart.getVisibleRange();
    if (to - from < 2) return false;
    let lo = Infinity, hi = -Infinity;
    for (let i = from; i < to; i++) {
      lo = Math.min(lo, data[i].low);
      hi = Math.max(hi, data[i].high);
    }
    if (!(hi > lo)) return false;
    const rows = Math.max(2, Math.round(rowsN));
    const step = (hi - lo) / rows;
    const up = new Array<number>(rows).fill(0), dn = new Array<number>(rows).fill(0);
    for (let i = from; i < to; i++) {
      const b = data[i];
      const vol = b.volume ?? 0;
      // spread the bar's volume across the rows its range covers
      const r0 = Math.max(0, Math.floor((b.low - lo) / step));
      const r1 = Math.min(rows - 1, Math.floor((b.high - lo) / step));
      const share = vol / (r1 - r0 + 1);
      for (let r = r0; r <= r1; r++) (b.close >= b.open ? up : dn)[r] += share;
    }
    const tot = up.map((u, i) => u + dn[i]);
    const max = Math.max(...tot);
    const poc = tot.indexOf(max);
    // value area: expand from POC until vaPct of volume
    const all = tot.reduce((a, b) => a + b, 0);
    let vaLo = poc, vaHi = poc, acc = tot[poc];
    while (acc < (all * vaPct) / 100 && (vaLo > 0 || vaHi < rows - 1)) {
      const below = vaLo > 0 ? tot[vaLo - 1] : -1;
      const above = vaHi < rows - 1 ? tot[vaHi + 1] : -1;
      if (above >= below) acc += tot[++vaHi];
      else acc += tot[--vaLo];
    }
    const maxW = (bounding.width * widthPct) / 100;
    const right = bounding.width;
    for (let r = 0; r < rows; r++) {
      const yTop = yAxis.convertToPixel(lo + (r + 1) * step);
      const yBot = yAxis.convertToPixel(lo + r * step);
      const h = Math.max(1, Math.abs(yBot - yTop) - 1);
      const inVa = r >= vaLo && r <= vaHi;
      const wu = (up[r] / max) * maxW, wd = (dn[r] / max) * maxW;
      ctx.fillStyle = inVa ? "rgba(34,197,139,0.32)" : "rgba(34,197,139,0.14)";
      ctx.fillRect(right - wu - wd, Math.min(yTop, yBot), wu, h);
      ctx.fillStyle = inVa ? "rgba(244,71,95,0.32)" : "rgba(244,71,95,0.14)";
      ctx.fillRect(right - wd, Math.min(yTop, yBot), wd, h);
    }
    const yPoc = Math.round(yAxis.convertToPixel(lo + (poc + 0.5) * step)) + 0.5;
    ctx.strokeStyle = COLORS.amber;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(right - maxW * 1.15, yPoc);
    ctx.lineTo(right, yPoc);
    ctx.stroke();
    return false;
  },
});

// ---------------------------------------------------------------------------
// Crypto derivatives (async calc over backfilled series)
// ---------------------------------------------------------------------------

export interface DerivsExtend {
  instrumentId: string;
  res: Resolution;
  /** Bumped when background data refreshes, to force a recalc. */
  v: number;
}

async function load(kind: SeriesKind, d: KLineData[], ext: DerivsExtend | undefined) {
  if (!ext?.instrumentId || !d.length) return null;
  try {
    return await ensureSeries(kind, ext.instrumentId, ext.res, d[0].timestamp);
  } catch {
    return null;
  }
}

const barMs = (ext?: DerivsExtend) => RESOLUTION_MS[ext?.res ?? "1h"];

reg<number>({
  name: "LIQ",
  shortName: "Liquidations USD",
  calcParams: [],
  precision: 2,
  shouldFormatBigNumber: true,
  shouldUpdate: recalcOnExtend,
  figures: [
    { key: "long", title: "Long: ", type: "bar", baseValue: 0, styles: () => ({ color: DOWN }) },
    { key: "short", title: "Short: ", type: "bar", baseValue: 0, styles: () => ({ color: UP }) },
  ],
  calc: async (d, ind) => {
    const pts = await load("liquidations", d, ind.extendData as DerivsExtend);
    const byTime = new Map(pts?.map(p => [p.time, p]));
    return d.map(bar => {
      const p = byTime.get(bar.timestamp);
      return p ? { long: -p.value, short: p.short } : {};
    });
  },
});

reg<number>({
  name: "OI",
  shortName: "Open Interest",
  calcParams: [],
  shouldFormatBigNumber: true,
  shouldUpdate: recalcOnExtend,
  figures: [{ key: "oi", title: "OI: ", type: "line" }],
  styles: { lines: [{ color: COLORS.amber, size: 1.5 }] } as never,
  calc: async (d, ind) => {
    const ext = ind.extendData as DerivsExtend;
    const pts = await load("oi", d, ext);
    if (!pts) return d.map(() => ({}));
    const ms = barMs(ext);
    return asOf(d, pts, ms, Math.max(ms, 4 * 3_600_000) * 2).map((x) => ({ oi: v(x) }));
  },
});

reg<number>({
  name: "FUNDING",
  shortName: "Funding %",
  precision: 4,
  calcParams: [],
  shouldUpdate: recalcOnExtend,
  figures: [
    {
      key: "f",
      title: "Funding: ",
      type: "bar",
      baseValue: 0,
      styles: ({ data }) => {
        const x = (data.current as R | null)?.f ?? 0;
        return { color: x >= 0 ? "rgba(34,197,139,0.6)" : "rgba(244,71,95,0.6)" };
      },
    },
  ],
  calc: async (d, ind) => {
    const ext = ind.extendData as DerivsExtend;
    const pts = await load("funding", d, ext);
    if (!pts) return d.map(() => ({}));
    return asOf(d, pts, barMs(ext), 9 * 3_600_000).map((x) => ({ f: ok(x) ? x * 100 : undefined }));
  },
});

reg<number>({
  name: "PFUNDING",
  shortName: "Pred. funding %",
  precision: 4,
  calcParams: [8, 0.01],
  shouldUpdate: recalcOnExtend,
  figures: [
    {
      key: "pf",
      title: "Predicted: ",
      type: "bar",
      baseValue: 0,
      styles: ({ data }) => {
        const x = (data.current as R | null)?.pf ?? 0;
        return { color: x >= 0 ? "rgba(34,197,139,0.45)" : "rgba(244,71,95,0.45)" };
      },
    },
    { key: "prem", title: "Premium: ", type: "line" },
  ],
  styles: { lines: [{ color: COLORS.violet }] } as never,
  calc: async (d, ind) => {
    const ext = ind.extendData as DerivsExtend;
    const pts = await load("premium", d, ext);
    if (!pts) return d.map(() => ({}));
    const [hours, interestPct] = ind.calcParams as number[];
    const interval = Math.max(1, hours) * 3_600_000;
    const interest = interestPct / 100;
    const prem = exact(d, pts);
    let window = -1, sum = 0, n = 0;
    return d.map((b, i) => {
      const w = Math.floor(b.timestamp / interval);
      if (w !== window) {
        window = w;
        sum = n = 0;
      }
      if (!ok(prem[i])) return {};
      sum += prem[i];
      n++;
      const avg = sum / n;
      const f = avg + Math.min(0.0005, Math.max(-0.0005, interest - avg));
      return { pf: f * 100, prem: prem[i] * 100 };
    });
  },
});

reg<number>({
  name: "LSR",
  shortName: "Long/Short",
  precision: 3,
  calcParams: [],
  shouldUpdate: recalcOnExtend,
  figures: [{ key: "r", title: "Ratio: ", type: "line" }],
  styles: { lines: [{ color: COLORS.teal, size: 1.5 }] } as never,
  calc: async (d, ind) => {
    const ext = ind.extendData as DerivsExtend;
    const pts = await load("lsr", d, ext);
    if (!pts) return d.map(() => ({}));
    const ms = barMs(ext);
    return asOf(d, pts, ms, Math.max(ms, 4 * 3_600_000) * 2).map((x) => ({ r: v(x) }));
  },
});

reg<number>({
  name: "CVD",
  shortName: "CVD",
  calcParams: [0],
  shouldFormatBigNumber: true,
  shouldUpdate: recalcOnExtend,
  figures: [{ key: "cvd", title: "CVD: ", type: "line" }],
  styles: { lines: [{ color: COLORS.teal, size: 1.5 }] } as never,
  calc: async (d, ind) => {
    const ext = ind.extendData as DerivsExtend;
    const pts = (await load("taker", d, ext)) ?? [];
    const taker = pts.length ? exact(d, pts) : null;
    const daily = ind.calcParams[0] === 1;
    let cum = 0, day = -1;
    return d.map((b, i) => {
      const dd = Math.floor(b.timestamp / 86_400_000);
      if (daily && dd !== day) {
        day = dd;
        cum = 0;
      }
      const vol = b.volume ?? 0;
      let delta: number;
      if (taker && ok(taker[i])) delta = 2 * taker[i] - vol;
      else {
        const range = b.high - b.low;
        delta = range > 0 ? (vol * (b.close - b.open)) / range : 0; // bar-shape estimate
      }
      cum += delta;
      return { cvd: cum };
    });
  },
});

reg<number>({
  name: "BASIS",
  shortName: "Basis",
  precision: 4,
  calcParams: [0],
  shouldUpdate: recalcOnExtend,
  figures: [
    {
      key: "b",
      title: "Basis: ",
      type: "bar",
      baseValue: 0,
      styles: ({ data }) => {
        const x = (data.current as R | null)?.b ?? 0;
        return { color: x >= 0 ? "rgba(34,197,139,0.55)" : "rgba(244,71,95,0.55)" };
      },
    },
  ],
  calc: async (d, ind) => {
    const ext = ind.extendData as DerivsExtend;
    const pts = await load("index", d, ext);
    if (!pts) return d.map(() => ({}));
    const idx = exact(d, pts);
    const abs = ind.calcParams[0] === 1;
    return d.map((b, i) => (ok(idx[i]) && idx[i] > 0 ? { b: abs ? b.close - idx[i] : ((b.close - idx[i]) / idx[i]) * 100 } : {}));
  },
});

// ---------------------------------------------------------------------------
// Compare symbol overlay (rebased to the main series)
// ---------------------------------------------------------------------------

export interface CompareExtend extends DerivsExtend {
  color: string;
  label: string;
}

reg<number>({
  name: "CMP",
  shortName: "Compare",
  series: "price",
  calcParams: [],
  shouldUpdate: recalcOnExtend,
  figures: [{ key: "c", title: "", type: "line" }],
  calc: async (d, ind) => {
    const ext = ind.extendData as CompareExtend;
    if (!ext?.instrumentId || !d.length) return [];
    let pts: { time: number; value: number }[];
    try {
      pts = await ensureSeries("close", ext.instrumentId, ext.res, d[0].timestamp);
    } catch {
      return d.map(() => ({}));
    }
    const raw = exact(d, pts);
    const i0 = raw.findIndex(ok);
    if (i0 < 0) return d.map(() => ({}));
    const k = d[i0].close / raw[i0];
    return raw.map((x) => ({ c: ok(x) ? x * k : undefined }));
  },
});

export function isDerivs(ind: Pick<Indicator, "name">) {
  return ind.name === "CMP" || !!INDICATOR_BY_NAME[ind.name]?.derivs;
}
