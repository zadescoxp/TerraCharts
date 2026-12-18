import type { DeepPartial, Styles } from "klinecharts";

const UP = "#22c58b";
const DOWN = "#f4475f";
const GRID = "rgba(255,255,255,0.035)";
const AXIS_TEXT = "#5a5e67";
const FONT = "Host Grotesk, ui-sans-serif, system-ui";

/** KLineChart styles matched to the TerraCharts tokens in globals.css. */
export const chartStyles: DeepPartial<Styles> = {
  grid: {
    horizontal: { color: GRID },
    vertical: { color: GRID },
  },
  candle: {
    bar: {
      upColor: UP, downColor: DOWN, noChangeColor: "#8b8f98",
      upBorderColor: UP, downBorderColor: DOWN, noChangeBorderColor: "#8b8f98",
      upWickColor: UP, downWickColor: DOWN, noChangeWickColor: "#8b8f98",
    },
    priceMark: {
      high: { color: "#8b8f98", textFamily: FONT },
      low: { color: "#8b8f98", textFamily: FONT },
      last: {
        upColor: UP, downColor: DOWN, noChangeColor: "#8b8f98",
        text: { family: FONT, borderRadius: 3 },
      },
    },
    tooltip: {
      title: { color: "#e8e9ec", family: FONT } as never,
      legend: { color: "#8b8f98", family: FONT } as never,
    },
  },
  indicator: {
    bars: [{ upColor: "rgba(34,197,139,0.45)", downColor: "rgba(244,71,95,0.45)", noChangeColor: "#5a5e67" }] as never,
    lines: [
      { color: "#ff6a3d" }, { color: "#2ad4c4" }, { color: "#9b7bff" }, { color: "#f5b83d" }, { color: "#e8e9ec" },
    ] as never,
    tooltip: {
      title: { color: "#8b8f98", family: FONT } as never,
      legend: { color: "#8b8f98", family: FONT } as never,
    },
  },
  xAxis: {
    axisLine: { color: "rgba(255,255,255,0.07)" },
    tickLine: { color: "rgba(255,255,255,0.07)" },
    tickText: { color: AXIS_TEXT, family: FONT },
  },
  yAxis: {
    axisLine: { color: "rgba(255,255,255,0.07)" },
    tickLine: { color: "rgba(255,255,255,0.07)" },
    tickText: { color: AXIS_TEXT, family: FONT },
  },
  separator: { color: "rgba(255,255,255,0.07)" },
  crosshair: {
    horizontal: {
      line: { color: "rgba(255,255,255,0.25)" },
      text: { backgroundColor: "#1a1c21", borderColor: "#1a1c21", family: FONT },
    },
    vertical: {
      line: { color: "rgba(255,255,255,0.25)" },
      text: { backgroundColor: "#1a1c21", borderColor: "#1a1c21", family: FONT },
    },
  },
};
