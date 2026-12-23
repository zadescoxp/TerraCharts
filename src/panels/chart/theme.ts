import type { DeepPartial, KLineData, NeighborData, Nullable, Styles, TooltipLegend } from "klinecharts";
import { COLORS, FONT, withAlpha } from "@/charting/palette";

export type ChartType = "candles" | "hollow" | "bars" | "line" | "area" | "heikin";
export type Scale = "normal" | "log" | "percent";

export interface ChartSettings {
  upColor: string;
  downColor: string;
  grid: boolean;
  /** IANA zone or "local". */
  timezone: string;
  lastPriceLine: boolean;
  highLowMarks: boolean;
  /** Candle colour rule: vs. open (default) or vs. previous close. */
  compareRule: "current_open" | "previous_close";
}

export const DEFAULT_SETTINGS: ChartSettings = {
  upColor: COLORS.up,
  downColor: COLORS.down,
  grid: true,
  timezone: "UTC",
  lastPriceLine: true,
  highLowMarks: true,
  compareRule: "current_open",
};

const GRID = "rgba(255,255,255,0.035)";
const AXIS_LINE = "rgba(255,255,255,0.07)";

/** Path icons (12×12) for the indicator tooltip feature buttons. */
const ICON = {
  settings: "M1 3.5h10M1 8.5h10M4 1.5v4M8 6.5v4",
  eye: "M1 6L3.5 3.2H8.5L11 6L8.5 8.8H3.5Z M5.2 6h1.6",
  plus: "M6 2v8M2 6h8",
  close: "M2.5 2.5L9.5 9.5M9.5 2.5L2.5 9.5",
};

const feature = (id: keyof typeof ICON) => ({
  id,
  position: "right" as const,
  marginLeft: 4,
  marginTop: 0,
  marginRight: 0,
  marginBottom: 0,
  paddingLeft: 2,
  paddingTop: 2,
  paddingRight: 2,
  paddingBottom: 2,
  size: 12,
  color: COLORS.faint,
  activeColor: COLORS.text,
  backgroundColor: "transparent",
  activeBackgroundColor: "rgba(255,255,255,0.08)",
  borderRadius: 3,
  type: "path" as const,
  content: { path: ICON[id], style: "stroke", lineWidth: 1.2 },
});

function fmtVol(v: number) {
  const a = Math.abs(v);
  if (a >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (a >= 1e3) return `${(v / 1e3).toFixed(2)}K`;
  return v.toFixed(2);
}

/** KLineChart styles matched to the TerraCharts tokens in globals.css. */
export function buildStyles(s: ChartSettings, type: ChartType, precision = 2, phone = false, orders = false): DeepPartial<Styles> {
  const UP = s.upColor;
  const DOWN = s.downColor;
  const NEUTRAL = COLORS.muted;
  const hollow = type === "hollow";
  const candleType =
    type === "bars" ? "ohlc" : type === "line" || type === "area" ? "area" : hollow ? "candle_up_stroke" : "candle_solid";

  const legend = (data: NeighborData<Nullable<KLineData>>): TooltipLegend[] => {
    const c = data.current;
    if (!c) return [];
    const prevClose = data.prev?.close ?? c.open;
    const chg = c.close - prevClose;
    const pct = prevClose ? (chg / prevClose) * 100 : 0;
    const col = chg >= 0 ? UP : DOWN;
    const f = (v: number) => v.toFixed(precision);
    return [
      { title: "O ", value: { text: f(c.open), color: col } },
      { title: "H ", value: { text: f(c.high), color: col } },
      { title: "L ", value: { text: f(c.low), color: col } },
      { title: "C ", value: { text: f(c.close), color: col } },
      { title: "", value: { text: phone ? `${chg >= 0 ? "+" : ""}${pct.toFixed(2)}%` : `${chg >= 0 ? "+" : ""}${f(chg)} (${chg >= 0 ? "+" : ""}${pct.toFixed(2)}%)`, color: col } },
      { title: "Vol ", value: { text: fmtVol(c.volume ?? 0), color: COLORS.muted } },
    ];
  };

  return {
    grid: {
      show: s.grid,
      horizontal: { color: GRID },
      vertical: { color: GRID },
    },
    candle: {
      type: candleType,
      bar: {
        compareRule: s.compareRule,
        upColor: UP, downColor: DOWN, noChangeColor: NEUTRAL,
        upBorderColor: UP, downBorderColor: DOWN, noChangeBorderColor: NEUTRAL,
        upWickColor: UP, downWickColor: DOWN, noChangeWickColor: NEUTRAL,
      },
      area: {
        lineSize: 1.6,
        lineColor: COLORS.terra,
        value: "close",
        backgroundColor:
          type === "line"
            ? "rgba(0,0,0,0)"
            : [
                { offset: 0, color: withAlpha(COLORS.terra, 0.02) },
                { offset: 1, color: withAlpha(COLORS.terra, 0.22) },
              ],
        point: { show: true, color: COLORS.terra, rippleColor: withAlpha(COLORS.terra, 0.3) },
      },
      priceMark: {
        high: { show: s.highLowMarks, color: NEUTRAL, textFamily: FONT },
        low: { show: s.highLowMarks, color: NEUTRAL, textFamily: FONT },
        last: {
          show: true,
          upColor: UP, downColor: DOWN, noChangeColor: NEUTRAL,
          line: { show: s.lastPriceLine, style: "dashed", dashedValue: [3, 3] },
          text: { family: FONT, borderRadius: 3 },
        },
      },
      tooltip: {
        showRule: "always",
        showType: "standard",
        // The toolbar above already names the market, and a phone has no room to repeat it.
        title: { show: !phone, color: COLORS.text, family: FONT, size: 12, weight: "600", template: "{name} · {period}" } as never,
        legend: { color: COLORS.faint, family: FONT, size: 11, marginLeft: 6, template: legend } as never,
      },
    },
    indicator: {
      ohlc: { upColor: UP, downColor: DOWN, noChangeColor: NEUTRAL } as never,
      bars: [{ upColor: withAlpha(UP, 0.45), downColor: withAlpha(DOWN, 0.45), noChangeColor: COLORS.faint }] as never,
      lines: [
        { color: COLORS.terra, size: 1.2 }, { color: COLORS.teal, size: 1.2 }, { color: COLORS.violet, size: 1.2 },
        { color: COLORS.amber, size: 1.2 }, { color: COLORS.text, size: 1.2 }, { color: "#4c8dff", size: 1.2 },
      ] as never,
      lastValueMark: { show: false },
      tooltip: {
        showRule: "always",
        title: { color: COLORS.muted, family: FONT, size: 11, showParams: true } as never,
        legend: { color: COLORS.muted, family: FONT, size: 11 } as never,
        features: [feature("settings"), feature("eye"), feature("close")] as never,
      },
    },
    xAxis: {
      axisLine: { color: AXIS_LINE },
      tickLine: { color: AXIS_LINE },
      tickText: { color: COLORS.faint, family: FONT },
    },
    yAxis: {
      axisLine: { color: AXIS_LINE },
      tickLine: { color: AXIS_LINE },
      tickText: { color: COLORS.faint, family: FONT },
    },
    separator: { color: AXIS_LINE, activeBackgroundColor: withAlpha(COLORS.terra, 0.12) },
    crosshair: {
      horizontal: {
        line: { color: "rgba(255,255,255,0.25)" },
        text: { backgroundColor: COLORS.overlay, borderColor: COLORS.overlay, family: FONT },
        // The + that places an order at the price under the pointer.
        features: orders ? [{ ...feature("plus"), size: 18, marginRight: 2, color: COLORS.text, backgroundColor: COLORS.overlay, activeBackgroundColor: COLORS.terra }] as never : [],
      },
      vertical: {
        line: { color: "rgba(255,255,255,0.25)" },
        text: { backgroundColor: COLORS.overlay, borderColor: COLORS.overlay, family: FONT },
      },
    },
    overlay: {
      point: { color: "#4c8dff", borderColor: "rgba(76,141,255,0.35)", activeColor: "#4c8dff", activeBorderColor: "rgba(76,141,255,0.35)" },
      line: { color: "#4c8dff" },
      text: { family: FONT },
    },
  };
}
