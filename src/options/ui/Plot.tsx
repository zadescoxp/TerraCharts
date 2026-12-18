"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { C } from "../format";

/**
 * Lightweight canvas plot used by every options panel: lines, areas, grouped
 * bars, scatter; reference lines; hover crosshair + tooltip; wheel zoom and
 * drag pan on x (double-click resets). No dependencies.
 */
export interface XY {
  x: number;
  y: number;
}

export interface PlotSeries {
  id: string;
  label: string;
  color: string;
  data: XY[];
  type?: "line" | "area" | "bar" | "scatter" | "step";
  width?: number;
  dash?: number[];
  axis?: "left" | "right";
  /** Bars: colour per point (e.g. green/red by sign). */
  colorOf?: (p: XY) => string;
  /** Draw a dot at every point (sparse series). */
  points?: boolean;
  /** Hide from tooltip. */
  quiet?: boolean;
  /** Format for tooltip value (defaults to the axis format). */
  format?: (v: number) => string;
}

export interface RefLine {
  value: number;
  color: string;
  label?: string;
  dash?: number[];
}

export interface PlotProps {
  series: PlotSeries[];
  xType?: "time" | "number";
  xFormat?: (v: number) => string;
  yFormat?: (v: number) => string;
  y2Format?: (v: number) => string;
  vLines?: RefLine[];
  hLines?: RefLine[];
  /** Always include 0 on the y axis (bars). */
  yZero?: boolean;
  /** Initial x window; user zoom overrides until reset or the key changes. */
  xDomain?: [number, number];
  /** Changing this resets zoom. */
  resetKey?: string | number;
  /** Disable zoom/pan. */
  static?: boolean;
  legend?: boolean;
  className?: string;
  onHoverX?: (x: number | null) => void;
  /** Extra tooltip rows for the hovered x. */
  tooltipExtra?: (x: number) => string | null;
}

const PAD = { top: 10, right: 10, bottom: 20, left: 8 };
const FONT = "11px var(--font-host-grotesk), ui-sans-serif, system-ui";

function niceStep(range: number, target: number) {
  const raw = range / Math.max(target, 1);
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / p;
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p;
}

function ticks(lo: number, hi: number, target: number) {
  if (!(hi > lo)) return [lo];
  const s = niceStep(hi - lo, target);
  const out: number[] = [];
  for (let v = Math.ceil(lo / s) * s; v <= hi + s * 1e-9; v += s) out.push(Math.abs(v) < s * 1e-9 ? 0 : v);
  return out;
}

const TIME_STEPS = [60e3, 300e3, 900e3, 1800e3, 3600e3, 3 * 3600e3, 6 * 3600e3, 12 * 3600e3, 864e5, 2 * 864e5, 7 * 864e5, 14 * 864e5, 30 * 864e5, 91 * 864e5, 182 * 864e5, 365 * 864e5];

function timeTicks(lo: number, hi: number, target: number) {
  const raw = (hi - lo) / Math.max(target, 1);
  const step = TIME_STEPS.find((s) => s >= raw) ?? TIME_STEPS[TIME_STEPS.length - 1];
  const off = new Date().getTimezoneOffset() * 60e3;
  const out: number[] = [];
  const start = Math.ceil((lo - off) / step) * step + off;
  for (let v = start; v <= hi; v += step) out.push(v);
  return { ticks: out, step };
}

function fmtTimeTick(v: number, step: number) {
  const d = new Date(v);
  const mon = d.toLocaleString("en-US", { month: "short" });
  if (step >= 30 * 864e5) return `${mon} ${String(d.getFullYear()).slice(2)}`;
  if (step >= 864e5) return `${d.getDate()} ${mon}`;
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

let measurer: CanvasRenderingContext2D | null = null;
/** Shared offscreen context for measuring label widths. */
function measureCtx() {
  if (!measurer && typeof document !== "undefined") measurer = document.createElement("canvas").getContext("2d");
  if (measurer) measurer.font = FONT;
  return measurer;
}

export const defaultFmt = (v: number) => {
  const a = Math.abs(v);
  if (a >= 1e9) return `${(v / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (a >= 1e4) return `${(v / 1e3).toFixed(0)}K`;
  if (a >= 100) return v.toFixed(0);
  if (a >= 1) return v.toFixed(2);
  return Number(v.toPrecision(3)).toString();
};

const timeFmt = (v: number) => new Date(v).toLocaleString();

export function Plot(props: PlotProps) {
  const { series, xType = "number", vLines = [], hLines = [], yZero, legend = true } = props;
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [hover, setHover] = useState<{ px: number; py: number } | null>(null);
  // User zoom is remembered per resetKey: changing the key drops it.
  const [zoomState, setZoomState] = useState<{ key: unknown; d: [number, number] } | null>(null);
  const zoom = zoomState && zoomState.key === props.resetKey ? zoomState.d : null;
  const setZoom = (d: [number, number] | null) => setZoomState(d ? { key: props.resetKey, d } : null);
  const drag = useRef<{ x0: number; d: [number, number] } | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    // ResizeObserver fires once on observe, which sets the initial size.
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const xFormat = props.xFormat ?? (xType === "time" ? timeFmt : defaultFmt);
  const yFormat = props.yFormat ?? defaultFmt;
  const y2Format = props.y2Format ?? yFormat;

  // Full x extent of the data.
  const extent = useMemo(() => {
    let lo = Infinity, hi = -Infinity;
    for (const s of series) for (const p of s.data) {
      if (!Number.isFinite(p.x)) continue;
      if (p.x < lo) lo = p.x;
      if (p.x > hi) hi = p.x;
    }
    return lo <= hi ? ([lo, hi] as [number, number]) : null;
  }, [series]);

  const xd: [number, number] | null = zoom ?? props.xDomain ?? extent;

  const layout = useMemo(() => {
    if (!xd || !size.w || !size.h) return null;
    let [x0, x1] = xd;
    if (x0 === x1) [x0, x1] = [x0 - 1, x1 + 1];
    const bars = series.filter((s) => s.type === "bar");
    // Bar width from the typical (median) x gap of the visible bars:
    // one tightly-spaced cluster should not make every bar a hairline.
    const gaps: number[] = [];
    for (const s of bars)
      for (let i = 1; i < s.data.length; i++) {
        const g = s.data[i].x - s.data[i - 1].x;
        if (g > 0 && s.data[i].x >= x0 && s.data[i - 1].x <= x1) gaps.push(g);
      }
    gaps.sort((a, b) => a - b);
    const gap = gaps.length ? gaps[Math.floor(gaps.length * 0.5)] : Infinity;
    if (bars.length && Number.isFinite(gap) && !zoom && !props.xDomain) {
      x0 -= gap / 2;
      x1 += gap / 2;
    }
    const yr = { left: [Infinity, -Infinity], right: [Infinity, -Infinity] } as Record<"left" | "right", [number, number]>;
    for (const s of series) {
      const r = yr[s.axis ?? "left"];
      for (const p of s.data) {
        if (p.x < x0 || p.x > x1 || !Number.isFinite(p.y)) continue;
        if (p.y < r[0]) r[0] = p.y;
        if (p.y > r[1]) r[1] = p.y;
      }
    }
    for (const l of hLines) {
      if (!Number.isFinite(l.value)) continue;
      yr.left[0] = Math.min(yr.left[0], l.value);
      yr.left[1] = Math.max(yr.left[1], l.value);
    }
    const fix = (r: [number, number], zero: boolean): [number, number] => {
      if (!(r[0] <= r[1])) return [0, 1];
      let [a, b] = r;
      if (zero || bars.length) {
        a = Math.min(a, 0);
        b = Math.max(b, 0);
      }
      if (a === b) [a, b] = [a - Math.abs(a || 1) * 0.1, b + Math.abs(b || 1) * 0.1];
      const pad = (b - a) * 0.06;
      return [a < 0 || !(zero || bars.length) ? a - pad : a, b + pad];
    };
    const yl = fix(yr.left, !!yZero);
    const hasRight = series.some((s) => s.axis === "right");
    const yrr = hasRight ? fix(yr.right, false) : yl;
    const ctx = measureCtx();
    const yt = ticks(yl[0], yl[1], Math.max(2, Math.floor(size.h / 42)));
    const yt2 = hasRight ? ticks(yrr[0], yrr[1], Math.max(2, Math.floor(size.h / 42))) : [];
    const lw = Math.max(...yt.map((v) => ctx?.measureText(yFormat(v)).width ?? 30), 20) + 8;
    const rw = hasRight ? Math.max(...yt2.map((v) => ctx?.measureText(y2Format(v)).width ?? 30), 20) + 8 : 0;
    const left = PAD.left + lw;
    const right = size.w - PAD.right - rw;
    const top = PAD.top + (legend ? 14 : 0);
    const bottom = size.h - PAD.bottom;
    const sx = (x: number) => left + ((x - x0) / (x1 - x0)) * (right - left);
    const sy = (y: number) => bottom - ((y - yl[0]) / (yl[1] - yl[0])) * (bottom - top);
    const sy2 = (y: number) => bottom - ((y - yrr[0]) / (yrr[1] - yrr[0])) * (bottom - top);
    const invx = (px: number) => x0 + ((px - left) / (right - left)) * (x1 - x0);
    return { x0, x1, yl, yrr, yt, yt2, left, right, top, bottom, sx, sy, sy2, invx, gap: Number.isFinite(gap) ? gap : 0, bars, hasRight };
  }, [xd, size, series, hLines, yZero, yFormat, y2Format, legend, zoom, props.xDomain]);

  // Draw.
  useEffect(() => {
    const cv = canvas.current;
    if (!cv || !layout) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(size.w * dpr);
    cv.height = Math.round(size.h * dpr);
    const ctx = cv.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    ctx.font = FONT;
    const L = layout;

    // Grid + y labels.
    ctx.textBaseline = "middle";
    ctx.lineWidth = 1;
    for (const v of L.yt) {
      const y = Math.round(L.sy(v)) + 0.5;
      ctx.strokeStyle = v === 0 ? C.lineStrong : C.line;
      ctx.beginPath();
      ctx.moveTo(L.left, y);
      ctx.lineTo(L.right, y);
      ctx.stroke();
      ctx.fillStyle = C.faint;
      ctx.textAlign = "right";
      ctx.fillText(yFormat(v), L.left - 6, y);
    }
    if (L.hasRight) {
      ctx.textAlign = "left";
      for (const v of L.yt2) ctx.fillText(y2Format(v), L.right + 6, L.sy2(v));
    }
    // X labels.
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillStyle = C.faint;
    const target = Math.max(2, Math.floor((L.right - L.left) / 90));
    if (xType === "time") {
      const t = timeTicks(L.x0, L.x1, target);
      for (const v of t.ticks) ctx.fillText(fmtTimeTick(v, t.step), L.sx(v), L.bottom + 5);
    } else {
      for (const v of ticks(L.x0, L.x1, target)) ctx.fillText(xFormat(v), L.sx(v), L.bottom + 5);
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(L.left, L.top - 2, L.right - L.left, L.bottom - L.top + 4);
    ctx.clip();

    // Bars (grouped).
    const nb = L.bars.length;
    if (nb) {
      const groupW = Math.max(2 * nb, ((L.gap || (L.x1 - L.x0) / 50) / (L.x1 - L.x0)) * (L.right - L.left) * 0.8);
      const bw = Math.max(2, groupW / nb - (nb > 1 && groupW / nb > 4 ? 1 : 0));
      L.bars.forEach((s, i) => {
        const sy = s.axis === "right" ? L.sy2 : L.sy;
        const y0 = sy(0);
        for (const p of s.data) {
          if (p.x < L.x0 || p.x > L.x1 || !Number.isFinite(p.y)) continue;
          const cx = L.sx(p.x) - groupW / 2 + i * (groupW / nb);
          const y = sy(p.y);
          ctx.fillStyle = s.colorOf ? s.colorOf(p) : s.color;
          ctx.fillRect(cx, Math.min(y, y0), bw, Math.max(1, Math.abs(y0 - y)));
        }
      });
    }

    // Lines / areas / scatter.
    for (const s of series) {
      if (s.type === "bar") continue;
      const sy = s.axis === "right" ? L.sy2 : L.sy;
      const pts = s.data.filter((p) => Number.isFinite(p.y) && Number.isFinite(p.x));
      if (!pts.length) continue;
      if (s.type === "scatter") {
        ctx.fillStyle = s.color;
        for (const p of pts) {
          ctx.beginPath();
          ctx.arc(L.sx(p.x), sy(p.y), 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
        continue;
      }
      ctx.beginPath();
      pts.forEach((p, i) => {
        const x = L.sx(p.x);
        const y = sy(p.y);
        if (i === 0) ctx.moveTo(x, y);
        else if (s.type === "step") {
          ctx.lineTo(x, sy(pts[i - 1].y));
          ctx.lineTo(x, y);
        } else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width ?? 1.5;
      ctx.setLineDash(s.dash ?? []);
      ctx.lineJoin = "round";
      ctx.stroke();
      ctx.setLineDash([]);
      if (s.type === "area") {
        const base = sy(Math.max(L.yl[0], Math.min(0, L.yl[1])));
        ctx.lineTo(L.sx(pts[pts.length - 1].x), base);
        ctx.lineTo(L.sx(pts[0].x), base);
        ctx.closePath();
        const g = ctx.createLinearGradient(0, L.top, 0, L.bottom);
        g.addColorStop(0, s.color + "40");
        g.addColorStop(1, s.color + "00");
        ctx.fillStyle = g;
        ctx.fill();
      }
      if (s.points || pts.length === 1) {
        ctx.fillStyle = s.color;
        for (const p of pts) {
          if (p.x < L.x0 || p.x > L.x1) continue;
          ctx.beginPath();
          ctx.arc(L.sx(p.x), sy(p.y), 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Reference lines; labels stagger down when they would overlap.
    ctx.textBaseline = "top";
    const placed: { x0: number; x1: number; row: number }[] = [];
    for (const l of vLines) {
      if (!Number.isFinite(l.value) || l.value < L.x0 || l.value > L.x1) continue;
      const x = Math.round(L.sx(l.value)) + 0.5;
      ctx.strokeStyle = l.color;
      ctx.setLineDash(l.dash ?? [3, 3]);
      ctx.beginPath();
      ctx.moveTo(x, L.top);
      ctx.lineTo(x, L.bottom);
      ctx.stroke();
      ctx.setLineDash([]);
      if (l.label) {
        const w = ctx.measureText(l.label).width + 8;
        const lx = Math.min(Math.max(x - w / 2, L.left), L.right - w);
        let row = 0;
        while (placed.some((p) => p.row === row && lx < p.x1 + 4 && lx + w > p.x0 - 4)) row++;
        placed.push({ x0: lx, x1: lx + w, row });
        const ly = L.top + row * 17;
        ctx.fillStyle = C.surface;
        ctx.fillRect(lx, ly, w, 15);
        ctx.fillStyle = l.color;
        ctx.textAlign = "left";
        ctx.fillText(l.label, lx + 4, ly + 2);
      }
    }
    for (const l of hLines) {
      if (!Number.isFinite(l.value)) continue;
      const y = Math.round(L.sy(l.value)) + 0.5;
      ctx.strokeStyle = l.color;
      ctx.setLineDash(l.dash ?? [3, 3]);
      ctx.beginPath();
      ctx.moveTo(L.left, y);
      ctx.lineTo(L.right, y);
      ctx.stroke();
      ctx.setLineDash([]);
      if (l.label) {
        ctx.fillStyle = l.color;
        ctx.textAlign = "right";
        ctx.textBaseline = "bottom";
        ctx.fillText(l.label, L.right - 4, y - 2);
        ctx.textBaseline = "top";
      }
    }

    // Crosshair.
    if (hover && hover.px >= L.left && hover.px <= L.right) {
      ctx.strokeStyle = "rgba(255,255,255,0.25)";
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(Math.round(hover.px) + 0.5, L.top);
      ctx.lineTo(Math.round(hover.px) + 0.5, L.bottom);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();

    // Legend.
    if (legend) {
      let lx = L.left;
      ctx.textBaseline = "top";
      ctx.textAlign = "left";
      for (const s of series) {
        if (s.quiet) continue;
        ctx.fillStyle = s.color;
        ctx.fillRect(lx, 4, 8, 8);
        ctx.fillStyle = C.muted;
        ctx.fillText(s.label, lx + 12, 2);
        lx += ctx.measureText(s.label).width + 24;
        if (lx > L.right - 40) break;
      }
    }
  }, [layout, series, vLines, hLines, hover, size, xType, xFormat, yFormat, y2Format, legend]);

  // Tooltip contents.
  const tip = useMemo(() => {
    if (!hover || !layout) return null;
    const L = layout;
    if (hover.px < L.left || hover.px > L.right) return null;
    const x = L.invx(hover.px);
    let bestX = NaN;
    let bd = Infinity;
    for (const s of series) for (const p of s.data) {
      const d = Math.abs(p.x - x);
      if (d < bd) [bd, bestX] = [d, p.x];
    }
    if (!Number.isFinite(bestX)) return null;
    const rows: { label: string; color: string; value: string }[] = [];
    for (const s of series) {
      if (s.quiet || !s.data.length) continue;
      let pt: XY | undefined;
      let d2 = Infinity;
      for (const p of s.data) {
        const d = Math.abs(p.x - bestX);
        if (d < d2) [d2, pt] = [d, p];
      }
      // Only show values close to the hovered x (within one bar gap / 3% of range).
      const tol = Math.max(L.gap * 0.6, (L.x1 - L.x0) * 0.03);
      if (!pt || d2 > tol || !Number.isFinite(pt.y)) continue;
      const f = s.format ?? (s.axis === "right" ? y2Format : yFormat);
      rows.push({ label: s.label, color: s.colorOf ? s.colorOf(pt) : s.color, value: f(pt.y) });
    }
    return { x: bestX, rows, extra: props.tooltipExtra?.(bestX) ?? null };
  }, [hover, layout, series, yFormat, y2Format, props]);

  const onHoverX = props.onHoverX;
  useEffect(() => onHoverX?.(tip ? tip.x : null), [tip, onHoverX]);

  return (
    <div ref={wrap} className={`relative h-full w-full select-none ${props.className ?? ""}`}>
      <canvas
        ref={canvas}
        className="absolute inset-0 h-full w-full"
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const px = e.clientX - r.left;
          const py = e.clientY - r.top;
          if (drag.current && layout) {
            const dx = ((px - drag.current.x0) / (layout.right - layout.left)) * (drag.current.d[1] - drag.current.d[0]);
            setZoom([drag.current.d[0] - dx, drag.current.d[1] - dx]);
          }
          setHover({ px, py });
        }}
        onMouseLeave={() => {
          setHover(null);
          drag.current = null;
        }}
        onMouseDown={(e) => {
          if (props.static || !xd) return;
          const r = e.currentTarget.getBoundingClientRect();
          drag.current = { x0: e.clientX - r.left, d: [...xd] as [number, number] };
        }}
        onMouseUp={() => (drag.current = null)}
        onDoubleClick={() => setZoom(null)}
        onWheel={(e) => {
          if (props.static || !layout || !xd) return;
          const r = e.currentTarget.getBoundingClientRect();
          const cx = layout.invx(e.clientX - r.left);
          const k = Math.exp(Math.sign(e.deltaY) * 0.12);
          setZoom([cx - (cx - xd[0]) * k, cx + (xd[1] - cx) * k]);
        }}
      />
      {tip && hover && (tip.rows.length > 0 || tip.extra) && (
        <div
          className="pointer-events-none absolute z-10 min-w-[120px] rounded-md border border-line-strong bg-overlay/95 px-2 py-1.5 text-[11px] shadow-xl"
          style={{
            left: hover.px > size.w / 2 ? undefined : hover.px + 12,
            right: hover.px > size.w / 2 ? size.w - hover.px + 12 : undefined,
            top: Math.min(Math.max(hover.py - 10, 4), Math.max(4, size.h - 24 - tip.rows.length * 16)),
          }}
        >
          <div className="mb-0.5 font-medium text-muted">{xFormat(tip.x)}</div>
          {tip.rows.map((r) => (
            <div key={r.label} className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 text-muted">
                <span className="size-1.5 rounded-full" style={{ background: r.color }} />
                {r.label}
              </span>
              <span className="num text-text">{r.value}</span>
            </div>
          ))}
          {tip.extra && <div className="mt-0.5 whitespace-pre text-faint">{tip.extra}</div>}
        </div>
      )}
    </div>
  );
}
