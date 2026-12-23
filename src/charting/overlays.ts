"use client";

import {
  registerOverlay,
  type Coordinate,
  type Chart,
  type Overlay,
  type OverlayFigure,
  type OverlayTemplate,
  type Bounding,
} from "klinecharts";
import { COLORS, FONT, withAlpha } from "./palette";

/**
 * Custom drawing overlays. Every TerraCharts drawing keeps its look in
 * `extendData.style` (colour, width, dash, fill) so the style editor can treat
 * built-in and custom overlays the same way (built-ins get the same values via
 * `overlay.styles`, see drawings.ts).
 */
export type Dash = "solid" | "dashed" | "dotted";

export interface DrawStyle {
  color: string;
  width: number;
  dash: Dash;
  /** Fill opacity 0..1 for shapes; 0 = no fill. */
  fill: number;
}

export interface DrawingExtend {
  style: DrawStyle;
  text?: string;
}

export const DEFAULT_STYLE: DrawStyle = { color: "#4c8dff", width: 1.5, dash: "solid", fill: 0.12 };

type O = Overlay<DrawingExtend>;

export const styleOf = (o: O): DrawStyle => ({ ...DEFAULT_STYLE, ...(o.extendData?.style ?? {}) });

export function lineStyle(s: DrawStyle, override: Partial<{ color: string; size: number; dash: Dash }> = {}) {
  const dash = override.dash ?? s.dash;
  return {
    color: override.color ?? s.color,
    size: override.size ?? s.width,
    style: dash === "solid" ? "solid" : "dashed",
    dashedValue: dash === "dotted" ? [1.5, 3] : [6, 4],
  };
}

export function fillStyle(s: DrawStyle, color = s.color, alpha = s.fill) {
  return {
    style: alpha > 0 ? "stroke_fill" : "stroke",
    color: withAlpha(color, alpha),
    borderColor: color,
    borderSize: s.width,
    borderStyle: s.dash === "solid" ? "solid" : "dashed",
    borderDashedValue: s.dash === "dotted" ? [1.5, 3] : [6, 4],
  };
}

const solidFill = (color: string, alpha: number) => ({ style: "fill", color: withAlpha(color, alpha) });

export function labelStyle(color: string, bg = "rgba(14,15,18,0.85)") {
  return {
    color,
    size: 11,
    family: FONT,
    weight: "500",
    backgroundColor: bg,
    borderColor: "transparent",
    borderSize: 0,
    borderRadius: 3,
    paddingLeft: 5,
    paddingRight: 5,
    paddingTop: 3,
    paddingBottom: 3,
  };
}

const text = (x: number, y: number, t: string, color: string, align = "left", baseline = "bottom", bg?: string): OverlayFigure => ({
  type: "text",
  attrs: { x, y, text: t, align, baseline },
  styles: labelStyle(color, bg),
  ignoreEvent: true,
});

const seg = (a: Coordinate, b: Coordinate, st: object): OverlayFigure => ({ type: "line", attrs: { coordinates: [a, b] }, styles: st });

function precisionOf(chart: Chart) {
  return chart.getSymbol()?.pricePrecision ?? 2;
}
const fmt = (chart: Chart, v: number) => v.toFixed(precisionOf(chart));

function fmtDuration(ms: number) {
  const a = Math.abs(ms);
  const m = Math.round(a / 60_000);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h${m % 60 ? ` ${m % 60}m` : ""}`;
  const d = Math.floor(h / 24);
  return `${d}d${h % 24 ? ` ${h % 24}h` : ""}`;
}

function pointVal(o: O, i: number) {
  return o.points[i]?.value ?? 0;
}

function base(name: string, totalStep: number, createPointFigures: OverlayTemplate<DrawingExtend>["createPointFigures"], extra: Partial<OverlayTemplate<DrawingExtend>> = {}) {
  registerOverlay<DrawingExtend>({
    name,
    totalStep,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures,
    ...extra,
  });
}

// ---------- alert levels (not a drawing: placed by ChartPanel) ----------

registerOverlay<string>({
  name: "alertLevel",
  totalStep: 2,
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: false,
  createPointFigures: ({ coordinates: [p], bounding }) =>
    p && [{
      type: "line", ignoreEvent: true,
      attrs: { coordinates: [{ x: 0, y: p.y }, { x: bounding.width, y: p.y }] },
      styles: { color: withAlpha(COLORS.amber, 0.65), size: 1, style: "dashed", dashedValue: [2, 4] },
    }],
  createYAxisFigures: ({ coordinates: [p], bounding, overlay, yAxis }) => {
    const left = yAxis?.isFromZero?.() ?? false;
    return p && [{
      type: "text", ignoreEvent: true,
      attrs: { x: left ? 0 : bounding.width, y: p.y, text: overlay.extendData, align: left ? "left" : "right", baseline: "middle" },
      styles: { ...labelStyle("#000", COLORS.amber) },
    }];
  },
});

// ---------- paper trades (not drawings either) ----------

/** `place` tells src/paper/ChartTrading.tsx where the line is, so its label can sit on it. */
registerOverlay<{ text: string; color: string; solid?: boolean; place: (y: number | null) => void }>({
  name: "paperLevel",
  totalStep: 2,
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: false,
  createPointFigures: ({ coordinates: [p], bounding, overlay }) => {
    const { color, solid, place } = overlay.extendData;
    place(p?.y ?? null);
    return p && [{
      type: "line", ignoreEvent: true,
      attrs: { coordinates: [{ x: 0, y: p.y }, { x: bounding.width, y: p.y }] },
      styles: { color: withAlpha(color, 0.7), size: 1, style: solid ? "solid" : "dashed", dashedValue: [6, 4] },
    }];
  },
  createYAxisFigures: ({ coordinates: [p], bounding, overlay, yAxis }) => {
    const left = yAxis?.isFromZero?.() ?? false;
    const { color, text } = overlay.extendData;
    return p && [{
      type: "text", ignoreEvent: true,
      attrs: { x: left ? 0 : bounding.width, y: p.y, text, align: left ? "left" : "right", baseline: "middle" },
      styles: { ...labelStyle(COLORS.text, COLORS.overlay), borderColor: color, borderSize: 1, borderStyle: "solid" },
    }];
  },
});

// ---------- shapes ----------

base("rectangle", 3, ({ coordinates, overlay }) => {
  if (coordinates.length < 2) return [];
  const [a, b] = coordinates;
  const s = styleOf(overlay as O);
  return [{ type: "polygon", attrs: { coordinates: [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }] }, styles: fillStyle(s) }];
});

base("circle", 3, ({ coordinates, overlay }) => {
  if (coordinates.length < 2) return [];
  const [a, b] = coordinates;
  const s = styleOf(overlay as O);
  return [{ type: "circle", attrs: { x: a.x, y: a.y, r: Math.hypot(b.x - a.x, b.y - a.y) }, styles: fillStyle(s) }];
});

base("ellipse", 3, ({ coordinates, overlay }) => {
  if (coordinates.length < 2) return [];
  const [a, b] = coordinates;
  const s = styleOf(overlay as O);
  const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, rx = Math.abs(b.x - a.x) / 2, ry = Math.abs(b.y - a.y) / 2;
  const pts: Coordinate[] = [];
  for (let i = 0; i < 72; i++) {
    const t = (i / 72) * Math.PI * 2;
    pts.push({ x: cx + rx * Math.cos(t), y: cy + ry * Math.sin(t) });
  }
  return [{ type: "polygon", attrs: { coordinates: pts }, styles: fillStyle(s) }];
});

base("triangle", 4, ({ coordinates, overlay }) => {
  const s = styleOf(overlay as O);
  if (coordinates.length < 3) return coordinates.length === 2 ? [seg(coordinates[0], coordinates[1], lineStyle(s))] : [];
  return [{ type: "polygon", attrs: { coordinates }, styles: fillStyle(s) }];
});

base("curve", 4, ({ coordinates, overlay }) => {
  // Quadratic arc: start, end, then a control point that bends it.
  const s = styleOf(overlay as O);
  if (coordinates.length < 2) return [];
  const [a, b] = coordinates;
  const c = coordinates[2] ?? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const pts: Coordinate[] = [];
  for (let i = 0; i <= 48; i++) {
    const t = i / 48;
    pts.push({
      x: (1 - t) ** 2 * a.x + 2 * (1 - t) * t * c.x + t * t * b.x,
      y: (1 - t) ** 2 * a.y + 2 * (1 - t) * t * c.y + t * t * b.y,
    });
  }
  return [{ type: "line", attrs: { coordinates: pts }, styles: lineStyle(s) }];
});

// ---------- arrows & annotations ----------

function arrowHead(a: Coordinate, b: Coordinate, size: number) {
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  return [
    { x: b.x - size * Math.cos(ang - Math.PI / 7), y: b.y - size * Math.sin(ang - Math.PI / 7) },
    b,
    { x: b.x - size * Math.cos(ang + Math.PI / 7), y: b.y - size * Math.sin(ang + Math.PI / 7) },
  ];
}

base("arrow", 3, ({ coordinates, overlay }) => {
  if (coordinates.length < 2) return [];
  const s = styleOf(overlay as O);
  const [a, b] = coordinates;
  return [
    seg(a, b, lineStyle(s)),
    { type: "polygon", attrs: { coordinates: arrowHead(a, b, 8 + s.width * 2) }, styles: { style: "fill", color: s.color } },
  ];
});

// Keep the saved overlay name. The stock annotation expects a plain string
// in extendData, whereas TerraCharts stores style and optional text together.
base("simpleAnnotation", 2, ({ chart, coordinates, overlay }) => {
  if (!coordinates.length) return [];
  const style = styleOf(overlay);
  const { x, y } = coordinates[0];
  const end = { x, y: y - 36 };
  return [
    seg(coordinates[0], end, lineStyle(style)),
    {
      type: "text",
      attrs: { ...end, text: fmt(chart, pointVal(overlay, 0)), align: "center", baseline: "bottom" },
      styles: labelStyle(COLORS.text, withAlpha(style.color, 0.85)),
    },
  ];
});

base(
  "note",
  2,
  ({ coordinates, overlay }) => {
    if (!coordinates.length) return [];
    const s = styleOf(overlay as O);
    const t = (overlay as O).extendData?.text || "Note";
    return [
      {
        type: "text",
        attrs: { x: coordinates[0].x, y: coordinates[0].y, text: t, align: "left", baseline: "middle" },
        styles: { ...labelStyle(s.color, withAlpha(s.color, Math.max(0.08, s.fill))), size: 12 },
      },
    ];
  },
  { needDefaultXAxisFigure: false, needDefaultYAxisFigure: false },
);

base(
  "callout",
  3,
  ({ coordinates, overlay }) => {
    if (coordinates.length < 2) return [];
    const s = styleOf(overlay as O);
    const t = (overlay as O).extendData?.text || "Callout";
    const [a, b] = coordinates;
    return [
      seg(a, b, lineStyle(s)),
      { type: "circle", attrs: { x: a.x, y: a.y, r: 2.5 }, styles: { style: "fill", color: s.color } },
      {
        type: "text",
        attrs: { x: b.x, y: b.y, text: t, align: b.x >= a.x ? "left" : "right", baseline: "middle" },
        styles: { ...labelStyle(COLORS.text, withAlpha(s.color, 0.85)), size: 12, paddingTop: 5, paddingBottom: 5, paddingLeft: 8, paddingRight: 8 },
      },
    ];
  },
  { needDefaultXAxisFigure: false, needDefaultYAxisFigure: false },
);

// ---------- fibonacci & gann ----------

const FIB_RET = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618];
const FIB_COLORS = ["#8b8f98", "#f4475f", "#f5b83d", "#22c58b", "#2ad4c4", "#4c8dff", "#8b8f98", "#9b7bff"];

base("fibRetracement", 3, ({ coordinates, overlay, chart }) => {
  if (coordinates.length < 2) return [];
  const o = overlay as O;
  const s = styleOf(o);
  const [a, b] = coordinates;
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x);
  const v0 = pointVal(o, 0), v1 = pointVal(o, 1);
  const figs: OverlayFigure[] = [];
  const ys = FIB_RET.map((l) => b.y + (a.y - b.y) * l);
  for (let i = 0; i < FIB_RET.length - 1; i++) {
    if (s.fill > 0) {
      figs.push({
        type: "polygon",
        attrs: { coordinates: [{ x: x0, y: ys[i] }, { x: x1, y: ys[i] }, { x: x1, y: ys[i + 1] }, { x: x0, y: ys[i + 1] }] },
        styles: solidFill(FIB_COLORS[i + 1], s.fill * 0.6),
        ignoreEvent: true,
      });
    }
  }
  FIB_RET.forEach((l, i) => {
    const c = FIB_COLORS[i];
    figs.push(seg({ x: x0, y: ys[i] }, { x: x1, y: ys[i] }, lineStyle(s, { color: c, size: Math.max(1, s.width - 0.5) })));
    figs.push(text(x0 + 2, ys[i] - 1, `${l} (${fmt(chart, v1 + (v0 - v1) * l)})`, c));
  });
  figs.push(seg(a, b, lineStyle(s, { color: COLORS.faint, dash: "dashed", size: 1 })));
  return figs;
});

const FIB_EXT = [0, 0.382, 0.618, 1, 1.272, 1.618, 2, 2.618];

base("fibExtension", 4, ({ coordinates, overlay, chart }) => {
  const o = overlay as O;
  const s = styleOf(o);
  if (coordinates.length < 2) return [];
  const [a, b] = coordinates;
  const figs: OverlayFigure[] = [seg(a, b, lineStyle(s, { dash: "dashed", size: 1 }))];
  if (coordinates.length < 3) return figs;
  const c = coordinates[2];
  figs.push(seg(b, c, lineStyle(s, { dash: "dashed", size: 1 })));
  const dv = pointVal(o, 1) - pointVal(o, 0);
  const dy = b.y - a.y;
  const x0 = c.x, x1 = c.x + Math.max(60, Math.abs(b.x - a.x));
  FIB_EXT.forEach((l, i) => {
    const y = c.y + dy * l;
    const col = FIB_COLORS[i % FIB_COLORS.length];
    figs.push(seg({ x: x0, y }, { x: x1, y }, lineStyle(s, { color: col, size: Math.max(1, s.width - 0.5) })));
    figs.push(text(x0 + 2, y - 1, `${l} (${fmt(chart, pointVal(o, 2) + dv * l)})`, col));
  });
  return figs;
});

const FAN = [0.236, 0.382, 0.5, 0.618, 0.786];

function rayTo(a: Coordinate, b: Coordinate, bounding: Bounding): Coordinate {
  if (b.x === a.x) return { x: a.x, y: b.y > a.y ? bounding.height : 0 };
  const k = (b.y - a.y) / (b.x - a.x);
  const x = b.x > a.x ? bounding.width : 0;
  return { x, y: a.y + k * (x - a.x) };
}

base("fibFan", 3, ({ coordinates, overlay, bounding }) => {
  if (coordinates.length < 2) return [];
  const s = styleOf(overlay as O);
  const [a, b] = coordinates;
  const figs: OverlayFigure[] = [seg(a, b, lineStyle(s, { dash: "dashed", size: 1 }))];
  FAN.forEach((l, i) => {
    const p = { x: b.x, y: b.y + (a.y - b.y) * l };
    const col = FIB_COLORS[(i + 1) % FIB_COLORS.length];
    figs.push(seg(a, rayTo(a, p, bounding), lineStyle(s, { color: col, size: Math.max(1, s.width - 0.5) })));
    figs.push(text(p.x + 3, p.y, String(l), col, "left", "middle"));
  });
  return figs;
});

const FIB_SEQ = [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144];

base(
  "fibTimeZones",
  3,
  ({ coordinates, overlay, bounding }) => {
    if (coordinates.length < 2) return [];
    const s = styleOf(overlay as O);
    const [a, b] = coordinates;
    const unit = b.x - a.x;
    if (Math.abs(unit) < 1) return [];
    const figs: OverlayFigure[] = [];
    FIB_SEQ.forEach((n, i) => {
      const x = a.x + unit * n;
      if (x < -50 || x > bounding.width + 50) return;
      const col = FIB_COLORS[i % FIB_COLORS.length];
      figs.push(seg({ x, y: 0 }, { x, y: bounding.height }, lineStyle(s, { color: col, size: Math.max(1, s.width - 0.5) })));
      figs.push(text(x + 3, 14, String(n), col, "left", "middle"));
    });
    return figs;
  },
  { needDefaultYAxisFigure: false },
);

const GANN = [0, 0.25, 0.382, 0.5, 0.618, 0.75, 1];

base("gannBox", 3, ({ coordinates, overlay }) => {
  if (coordinates.length < 2) return [];
  const s = styleOf(overlay as O);
  const [a, b] = coordinates;
  const figs: OverlayFigure[] = [
    { type: "polygon", attrs: { coordinates: [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }] }, styles: fillStyle(s, s.color, s.fill * 0.5) },
  ];
  for (const l of GANN.slice(1, -1)) {
    const x = a.x + (b.x - a.x) * l, y = a.y + (b.y - a.y) * l;
    figs.push(seg({ x, y: a.y }, { x, y: b.y }, lineStyle(s, { size: 1, dash: "dotted" })));
    figs.push(seg({ x: a.x, y }, { x: b.x, y }, lineStyle(s, { size: 1, dash: "dotted" })));
    figs.push(text(x, Math.max(a.y, b.y) + 2, String(l), COLORS.muted, "center", "top"));
    figs.push(text(Math.min(a.x, b.x) - 2, y, String(l), COLORS.muted, "right", "middle"));
  }
  figs.push(seg(a, b, lineStyle(s, { size: 1 })));
  figs.push(seg({ x: a.x, y: b.y }, { x: b.x, y: a.y }, lineStyle(s, { size: 1 })));
  return figs;
});

// ---------- position tools (long / short with R:R) ----------

function position(name: string, long: boolean) {
  base(
    name,
    3,
    ({ coordinates, overlay, chart }) => {
      const o = overlay as O;
      if (coordinates.length < 2) return [];
      const [e, t] = coordinates;
      const entry = pointVal(o, 0), target = pointVal(o, 1);
      // 3rd point (stop) is added after the 2-click draw; until then mirror the target.
      const stop = o.points[2]?.value ?? entry - (target - entry);
      const yStop = coordinates[2]?.y ?? e.y - (t.y - e.y);
      const x0 = Math.min(e.x, t.x), x1 = Math.max(e.x, t.x, e.x + 40);
      const box = (y0: number, y1: number, col: string): OverlayFigure => ({
        type: "polygon",
        attrs: { coordinates: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }] },
        styles: solidFill(col, 0.16),
      });
      const isLong = target >= entry;
      const reward = Math.abs(target - entry), risk = Math.abs(entry - stop);
      const rr = risk > 0 ? reward / risk : 0;
      const pct = (v: number) => `${(((v - entry) / entry) * 100).toFixed(2)}%`;
      const mid = (x0 + x1) / 2;
      return [
        box(e.y, t.y, COLORS.up),
        box(e.y, yStop, COLORS.down),
        seg({ x: x0, y: e.y }, { x: x1, y: e.y }, { color: COLORS.muted, size: 1 }),
        t.y <= e.y
          ? text(mid, t.y - 3, `Target ${fmt(chart, target)}  ${pct(target)}`, COLORS.text, "center", "bottom", withAlpha(COLORS.up, 0.85))
          : text(mid, t.y + 3, `Target ${fmt(chart, target)}  ${pct(target)}`, COLORS.text, "center", "top", withAlpha(COLORS.up, 0.85)),
        yStop >= e.y
          ? text(mid, yStop + 3, `Stop ${fmt(chart, stop)}  ${pct(stop)}`, COLORS.text, "center", "top", withAlpha(COLORS.down, 0.85))
          : text(mid, yStop - 3, `Stop ${fmt(chart, stop)}  ${pct(stop)}`, COLORS.text, "center", "bottom", withAlpha(COLORS.down, 0.85)),
        text(mid, e.y, `${isLong ? "Long" : "Short"} ${fmt(chart, entry)} · R:R ${rr.toFixed(2)}`, COLORS.text, "center", "middle", "rgba(26,28,33,0.92)"),
      ];
    },
  );
  void long;
}
position("longPosition", true);
position("shortPosition", false);

// ---------- measuring ----------

function measureLabel(o: O, chart: Chart) {
  const p0 = o.points[0], p1 = o.points[1];
  const v0 = p0?.value ?? 0, v1 = p1?.value ?? 0;
  const dv = v1 - v0;
  const bars = (p1?.dataIndex ?? 0) - (p0?.dataIndex ?? 0);
  const dt = (p1?.timestamp ?? 0) - (p0?.timestamp ?? 0);
  return { dv, pct: v0 ? (dv / v0) * 100 : 0, bars, dt, prec: precisionOf(chart) };
}

base("priceRange", 3, ({ coordinates, overlay, chart }) => {
  if (coordinates.length < 2) return [];
  const o = overlay as O;
  const s = styleOf(o);
  const [a, b] = coordinates;
  const m = measureLabel(o, chart);
  const col = m.dv >= 0 ? COLORS.up : COLORS.down;
  const x = (a.x + b.x) / 2;
  return [
    { type: "polygon", attrs: { coordinates: [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }] }, styles: solidFill(col, s.fill || 0.12) },
    seg({ x, y: a.y }, { x, y: b.y }, { color: col, size: 1 }),
    { type: "polygon", attrs: { coordinates: arrowHead({ x, y: a.y }, { x, y: b.y }, 7) }, styles: { style: "fill", color: col } },
    text(x, b.y + (m.dv >= 0 ? -6 : 6), `${m.dv >= 0 ? "+" : ""}${m.dv.toFixed(m.prec)} (${m.pct.toFixed(2)}%)`, COLORS.text, "center", m.dv >= 0 ? "bottom" : "top", withAlpha(col, 0.9)),
  ];
});

base("dateRange", 3, ({ coordinates, overlay, chart }) => {
  if (coordinates.length < 2) return [];
  const o = overlay as O;
  const s = styleOf(o);
  const [a, b] = coordinates;
  const m = measureLabel(o, chart);
  const y = (a.y + b.y) / 2;
  const col = s.color;
  return [
    { type: "polygon", attrs: { coordinates: [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }] }, styles: solidFill(col, s.fill || 0.12) },
    seg({ x: a.x, y }, { x: b.x, y }, { color: col, size: 1 }),
    { type: "polygon", attrs: { coordinates: arrowHead({ x: a.x, y }, { x: b.x, y }, 7) }, styles: { style: "fill", color: col } },
    text((a.x + b.x) / 2, Math.max(a.y, b.y) + 6, `${m.bars} bars · ${fmtDuration(m.dt)}`, COLORS.text, "center", "top", withAlpha(col, 0.9)),
  ];
});

base("measure", 3, ({ coordinates, overlay, chart }) => {
  if (coordinates.length < 2) return [];
  const o = overlay as O;
  const [a, b] = coordinates;
  const m = measureLabel(o, chart);
  const col = m.dv >= 0 ? COLORS.up : COLORS.down;
  return [
    { type: "polygon", attrs: { coordinates: [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }] }, styles: solidFill(col, 0.14) },
    seg(a, b, { color: col, size: 1, style: "dashed", dashedValue: [4, 3] }),
    text(
      (a.x + b.x) / 2,
      b.y + (m.dv >= 0 ? -6 : 6),
      `${m.dv >= 0 ? "+" : ""}${m.dv.toFixed(m.prec)} (${m.pct.toFixed(2)}%) · ${m.bars} bars · ${fmtDuration(m.dt)}`,
      COLORS.text,
      "center",
      m.dv >= 0 ? "bottom" : "top",
      withAlpha(col, 0.9),
    ),
  ];
});

// ---------- anchored VWAP ----------

base(
  "anchoredVwap",
  2,
  ({ coordinates, overlay, chart, xAxis, yAxis }) => {
    if (!coordinates.length || !xAxis || !yAxis) return [];
    const o = overlay as O;
    const s = styleOf(o);
    const t0 = o.points[0]?.timestamp;
    const data = chart.getDataList();
    if (t0 == null || !data.length) return [];
    let i0 = data.findIndex((k) => k.timestamp >= t0);
    if (i0 < 0) return [];
    const { from, to } = chart.getVisibleRange();
    let pv = 0, vol = 0;
    const pts: Coordinate[] = [];
    for (let i = i0; i < data.length; i++) {
      const k = data[i];
      const tp = (k.high + k.low + k.close) / 3;
      pv += tp * (k.volume ?? 0);
      vol += k.volume ?? 0;
      if (i >= from - 1 && i <= to + 1 && vol > 0) pts.push({ x: xAxis.convertToPixel(i), y: yAxis.convertToPixel(pv / vol) });
    }
    i0 = Math.max(i0, from);
    const figs: OverlayFigure[] = [{ type: "line", attrs: { coordinates: pts }, styles: lineStyle(s) }];
    const last = pts.at(-1);
    if (last && vol > 0) figs.push(text(last.x + 4, last.y, `AVWAP ${fmt(chart, pv / vol)}`, s.color, "left", "middle"));
    return figs;
  },
  { needDefaultYAxisFigure: false },
);

/** Overlays that are TerraCharts-registered (style read from extendData). */
export const CUSTOM_OVERLAYS = new Set([
  "rectangle", "circle", "ellipse", "triangle", "curve", "arrow", "note", "callout",
  "fibRetracement", "fibExtension", "fibFan", "fibTimeZones", "gannBox",
  "longPosition", "shortPosition", "priceRange", "dateRange", "measure", "anchoredVwap",
]);

export const TEXT_OVERLAYS = new Set(["note", "callout"]);
export const POSITION_OVERLAYS = new Set(["longPosition", "shortPosition"]);
