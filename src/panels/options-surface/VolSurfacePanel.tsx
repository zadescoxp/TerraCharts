"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { PanelProps } from "@/core/panels";
import { groupByExpiry, primaryVenue, smile } from "@/options/analytics";
import { useQuotes } from "@/options/client/data";
import { interp } from "@/options/math";
import { C, fmtDte, fmtExpiry, fmtIv, fmtStrike, VENUE_LABEL } from "@/options/format";
import { LiveBadge, MiniSeg, OptionsToolbar, PanelState, Stat, StatRow, useOptionsPanel, type OptionsParams } from "@/options/ui/chrome";

export interface SurfaceParams extends OptionsParams {
  view?: "heatmap" | "3d";
  /** Half-width of the log-moneyness window, e.g. 0.4 = ±40%. */
  width?: number;
}

interface Surface {
  xs: number[]; // log-moneyness grid
  rows: { expiry: number; F: number; iv: number[] }[];
  lo: number;
  hi: number;
  /** Colour / height range: 3rd–97th percentile, so a few spiky short-dated wings don't wash out the rest. */
  cLo: number;
  cHi: number;
}

const RAMP = ["#14308f", "#1a6dff", "#12bdf0", "#24d675", "#faed21", "#ff7512", "#f5160c"];
function hex(h: string) {
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}
const RAMP_RGB = RAMP.map(hex);
function ramp(t: number) {
  const x = Math.min(Math.max(t, 0), 1) * (RAMP_RGB.length - 1);
  const i = Math.min(Math.floor(x), RAMP_RGB.length - 2);
  const f = x - i;
  const a = RAMP_RGB[i], b = RAMP_RGB[i + 1];
  return `rgb(${Math.round(a[0] + (b[0] - a[0]) * f)},${Math.round(a[1] + (b[1] - a[1]) * f)},${Math.round(a[2] + (b[2] - a[2]) * f)})`;
}

function buildSurface(quotes: ReturnType<typeof useQuotes>["quotes"], width: number, cols = 33): Surface | null {
  const xs = Array.from({ length: cols }, (_, i) => -width + (2 * width * i) / (cols - 1));
  const rows: Surface["rows"] = [];
  let lo = Infinity, hi = -Infinity;
  for (const [expiry, qs] of groupByExpiry(quotes)) {
    if (expiry - Date.now() < 12 * 3600_000) continue;
    const pts = smile(qs);
    if (pts.length < 4) continue;
    const mx = pts.map((p) => p.logMoney);
    const iv = xs.map((x) => (x < mx[0] - 0.02 || x > mx[mx.length - 1] + 0.02 ? NaN : interp(mx, pts.map((p) => p.iv), x)));
    for (const v of iv) if (Number.isFinite(v)) [lo, hi] = [Math.min(lo, v), Math.max(hi, v)];
    rows.push({ expiry, F: Math.exp(-pts[0].logMoney) * pts[0].strike, iv });
  }
  if (!rows.length) return null;
  const all = rows.flatMap((r) => r.iv.filter(Number.isFinite)).sort((a, b) => a - b);
  const q = (p: number) => all[Math.min(all.length - 1, Math.floor(p * all.length))];
  return { xs, rows, lo, hi, cLo: q(0.03), cHi: q(0.97) };
}

export default function VolSurfacePanel(props: PanelProps<SurfaceParams>) {
  const { params, updateParams, setTitle } = props;
  const panel = useOptionsPanel(props);
  const { quotes, data, loading, error, updated, refresh } = useQuotes(panel.base, panel.venues);
  const view = params.view ?? "heatmap";
  const width = params.width ?? 0.4;
  useEffect(() => setTitle(`${panel.base} Vol Surface`), [panel.base, setTitle]);

  // One venue's surface is smoother; aggregate only when the user picked venues.
  const pv = useMemo(() => primaryVenue(quotes), [quotes]);
  const src = useMemo(() => (panel.venues && panel.venues.length > 1 ? quotes : quotes.filter((q) => q.venue === pv)), [quotes, pv, panel.venues]);
  const surf = useMemo(() => buildSurface(src, width), [src, width]);

  return (
    <div className="flex h-full flex-col">
      <OptionsToolbar
        panel={panel}
        right={
          <>
            <MiniSeg value={String(width) as "0.2" | "0.4" | "0.7"} options={["0.2", "0.4", "0.7"] as const} onChange={(w) => updateParams({ width: Number(w) })} labels={{ "0.2": "±20%", "0.4": "±40%", "0.7": "±70%" }} />
            <MiniSeg value={view} options={["heatmap", "3d"] as const} onChange={(v) => updateParams({ view: v })} labels={{ heatmap: "Heatmap", "3d": "3D" }} />
            <LiveBadge updated={updated} loading={loading} error={error} onRefresh={refresh} />
          </>
        }
      />
      <StatRow>
        <Stat label="Source" value={panel.venues && panel.venues.length > 1 ? "Aggregate" : pv ? VENUE_LABEL[pv] : "–"} tone="muted" />
        <Stat label="Expiries" value={surf?.rows.length ?? "–"} />
        <Stat label="Min IV" value={fmtIv(surf?.lo)} />
        <Stat label="Max IV" value={fmtIv(surf?.hi)} />
        <div className="ml-auto flex items-center gap-1.5 text-[10px] text-faint">
          {fmtIv(surf?.cLo, 0)}
          <span className="h-2 w-28 rounded-sm" style={{ background: `linear-gradient(90deg, ${RAMP.join(",")})` }} />
          {fmtIv(surf?.cHi, 0)}+
        </div>
      </StatRow>
      <div className="min-h-0 flex-1">
        <PanelState loading={loading && !data} error={error} empty={!surf} emptyText="Not enough quotes to build a surface">
          {surf && (view === "heatmap" ? <Heatmap s={surf} /> : <Surface3D s={surf} />)}
        </PanelState>
      </div>
    </div>
  );
}

function useCanvas(draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, deps: unknown[]) {
  const wrap = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const c = cv.current;
    if (!c || !size.w) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = size.w * dpr;
    c.height = size.h * dpr;
    const ctx = c.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    ctx.font = "11px var(--font-host-grotesk), ui-sans-serif";
    draw(ctx, size.w, size.h);
  }, [size, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  return { wrap, cv, size };
}

const PAD = { l: 78, r: 10, t: 8, b: 22 };

function Heatmap({ s }: { s: Surface }) {
  const [hover, setHover] = useState<{ i: number; j: number; px: number; py: number } | null>(null);
  const { wrap, cv, size } = useCanvas(
    (ctx, w, h) => {
      const cw = (w - PAD.l - PAD.r) / s.xs.length;
      const rh = (h - PAD.t - PAD.b) / s.rows.length;
      s.rows.forEach((row, j) => {
        row.iv.forEach((v, i) => {
          const x = PAD.l + i * cw;
          const y = PAD.t + j * rh;
          if (!Number.isFinite(v)) {
            ctx.fillStyle = C.raised;
            ctx.fillRect(x, y, cw - 1, rh - 1);
            return;
          }
          ctx.fillStyle = ramp((v - s.cLo) / (s.cHi - s.cLo || 1));
          ctx.fillRect(x, y, cw - 1, rh - 1);
          if (cw > 34 && rh > 14) {
            ctx.fillStyle = "rgba(0,0,0,0.65)";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText((v * 100).toFixed(0), x + cw / 2, y + rh / 2);
          }
        });
        ctx.fillStyle = C.muted;
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        ctx.fillText(`${fmtExpiry(row.expiry)} ${fmtDte(row.expiry)}`, PAD.l - 6, PAD.t + j * rh + rh / 2);
      });
      ctx.fillStyle = C.faint;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      const every = Math.ceil(40 / cw);
      s.xs.forEach((x, i) => {
        if (i % every) return;
        ctx.fillText(`${((Math.exp(x) - 1) * 100).toFixed(0)}%`, PAD.l + i * cw + cw / 2, h - PAD.b + 5);
      });
      // ATM column marker.
      const atm = s.xs.findIndex((x) => Math.abs(x) < 1e-9);
      if (atm >= 0) {
        ctx.strokeStyle = C.text;
        ctx.setLineDash([2, 3]);
        ctx.strokeRect(PAD.l + atm * cw - 0.5, PAD.t - 0.5, cw, h - PAD.t - PAD.b);
        ctx.setLineDash([]);
      }
    },
    [s],
  );
  const cell = hover ? s.rows[hover.j] : null;
  const iv = cell?.iv[hover!.i];
  return (
    <div ref={wrap} className="relative h-full w-full">
      <canvas
        ref={cv}
        className="absolute inset-0 h-full w-full"
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const px = e.clientX - r.left, py = e.clientY - r.top;
          const i = Math.floor((px - PAD.l) / ((size.w - PAD.l - PAD.r) / s.xs.length));
          const j = Math.floor((py - PAD.t) / ((size.h - PAD.t - PAD.b) / s.rows.length));
          setHover(i >= 0 && i < s.xs.length && j >= 0 && j < s.rows.length ? { i, j, px, py } : null);
        }}
        onMouseLeave={() => setHover(null)}
      />
      {hover && cell && (
        <div
          className="pointer-events-none absolute z-10 rounded-md border border-line-strong bg-overlay/95 px-2 py-1.5 text-[11px] shadow-xl"
          style={{ left: Math.min(hover.px + 12, size.w - 170), top: Math.min(hover.py + 12, size.h - 70) }}
        >
          <div className="font-medium text-muted">{fmtExpiry(cell.expiry)} · {fmtDte(cell.expiry)}</div>
          <div className="num text-muted">K ≈ {fmtStrike(Math.round(cell.F * Math.exp(s.xs[hover.i])))} ({((Math.exp(s.xs[hover.i]) - 1) * 100).toFixed(0)}% from F)</div>
          <div className="num text-text">IV {fmtIv(iv)}</div>
        </div>
      )}
      <div className="pointer-events-none absolute bottom-0.5 left-2 text-[10px] text-faint">K / F − 1</div>
    </div>
  );
}

/** Rotatable 3D mesh drawn with canvas 2D (painter's algorithm), no WebGL dependency. */
function Surface3D({ s }: { s: Surface }) {
  const [rot, setRot] = useState({ yaw: -0.7, pitch: 0.55 });
  const drag = useRef<{ x: number; y: number; r: typeof rot } | null>(null);
  const { wrap, cv } = useCanvas(
    (ctx, w, h) => {
      const nx = s.xs.length, ny = s.rows.length;
      // Model space: x ∈ [-1,1] moneyness, y ∈ [-1,1] expiry index, z ∈ [0,1] IV.
      const P = (i: number, j: number, v: number) => {
        const x = (i / (nx - 1)) * 2 - 1;
        const y = (j / Math.max(ny - 1, 1)) * 2 - 1;
        const z = (Math.min(Math.max((v - s.cLo) / (s.cHi - s.cLo || 1), -0.1), 1.15)) * 1.1 - 0.4;
        const cy = Math.cos(rot.yaw), sy = Math.sin(rot.yaw);
        const cp = Math.cos(rot.pitch), sp = Math.sin(rot.pitch);
        const x1 = x * cy - y * sy;
        const y1 = x * sy + y * cy;
        const yy = y1 * cp - z * sp;
        const depth = y1 * sp + z * cp;
        const scale = Math.min(w, h) * 0.42;
        const persp = 1 / (1 + yy * 0.15);
        return { X: w / 2 + x1 * scale * persp, Y: h / 2 + 10 - depth * scale * persp, d: yy };
      };
      const quads: { pts: { X: number; Y: number }[]; d: number; v: number }[] = [];
      for (let j = 0; j < ny - 1; j++)
        for (let i = 0; i < nx - 1; i++) {
          const vs = [s.rows[j].iv[i], s.rows[j].iv[i + 1], s.rows[j + 1].iv[i + 1], s.rows[j + 1].iv[i]];
          if (vs.some((v) => !Number.isFinite(v))) continue;
          const pts = [P(i, j, vs[0]), P(i + 1, j, vs[1]), P(i + 1, j + 1, vs[2]), P(i, j + 1, vs[3])];
          quads.push({ pts, d: pts.reduce((a, p) => a + p.d, 0) / 4, v: vs.reduce((a, b) => a + b, 0) / 4 });
        }
      quads.sort((a, b) => b.d - a.d);
      for (const q of quads) {
        ctx.beginPath();
        q.pts.forEach((p, k) => (k ? ctx.lineTo(p.X, p.Y) : ctx.moveTo(p.X, p.Y)));
        ctx.closePath();
        ctx.fillStyle = ramp((q.v - s.cLo) / (s.cHi - s.cLo || 1));
        ctx.fill();
        ctx.strokeStyle = "rgba(0,0,0,0.25)";
        ctx.lineWidth = 0.5;
        ctx.stroke();
      }
      // Axis labels at the base corners.
      ctx.fillStyle = C.muted;
      ctx.textAlign = "center";
      const a = P(0, 0, s.cLo), b = P(nx - 1, 0, s.cLo), c = P(0, ny - 1, s.cLo);
      ctx.fillText(`${((Math.exp(s.xs[0]) - 1) * 100).toFixed(0)}%`, a.X, a.Y + 14);
      ctx.fillText(`+${((Math.exp(s.xs[nx - 1]) - 1) * 100).toFixed(0)}%`, b.X, b.Y + 14);
      ctx.fillText(fmtExpiry(s.rows[0].expiry), a.X - 30, a.Y);
      ctx.fillText(fmtExpiry(s.rows[ny - 1].expiry), c.X - 30, c.Y);
      ctx.fillStyle = C.faint;
      ctx.textAlign = "left";
      ctx.fillText("Drag to rotate · strike (K/F) × expiry × IV", 8, h - 8);
    },
    [s, rot],
  );
  return (
    <div
      ref={wrap}
      className="relative h-full w-full cursor-grab active:cursor-grabbing"
      onMouseDown={(e) => (drag.current = { x: e.clientX, y: e.clientY, r: rot })}
      onMouseMove={(e) => {
        const d = drag.current;
        if (!d) return;
        setRot({ yaw: d.r.yaw + (e.clientX - d.x) * 0.008, pitch: Math.min(1.4, Math.max(0.05, d.r.pitch + (e.clientY - d.y) * 0.006)) });
      }}
      onMouseUp={() => (drag.current = null)}
      onMouseLeave={() => (drag.current = null)}
    >
      <canvas ref={cv} className="absolute inset-0 h-full w-full" />
    </div>
  );
}
