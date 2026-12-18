"use client";

import { BarChart3Icon, Camera, CandlestickChart, Ruler, Settings2, Sigma, Slash, Undo2, Redo2, Rows4, Minus, Layers } from "lucide-react";
import { registerCommand } from "@/core/commands";
import { openPanel } from "@/core/workspace";
import { activeChart } from "./active";
import { INDICATORS } from "./catalog";

/**
 * ⌘K commands for the chart window. Each acts on the active chart, opening a
 * chart first if none exists.
 */
let done = false;

function withChart(fn: (c: NonNullable<ReturnType<typeof activeChart>>) => void) {
  const c = activeChart();
  if (c) return fn(c);
  openPanel("chart");
  // the new chart registers itself once mounted
  let tries = 0;
  const t = setInterval(() => {
    const n = activeChart();
    if (n || ++tries > 40) {
      clearInterval(t);
      if (n) fn(n);
    }
  }, 100);
}

export function registerChartCommands() {
  if (done) return;
  done = true;
  registerCommand({ id: "chart.indicators", group: "Chart", title: "Indicators…", icon: Sigma, shortcut: "/", keywords: ["study", "studies", "fx"], run: () => withChart((c) => c.openIndicators()) });
  registerCommand({ id: "chart.compare", group: "Chart", title: "Compare symbol…", icon: Layers, keywords: ["overlay", "add symbol"], run: () => withChart((c) => c.openCompare()) });
  registerCommand({ id: "chart.screenshot", group: "Chart", title: "Chart: export PNG", icon: Camera, keywords: ["screenshot", "image", "snapshot"], run: () => withChart((c) => c.screenshot()) });
  registerCommand({ id: "chart.settings", group: "Chart", title: "Chart settings", icon: Settings2, keywords: ["colors", "timezone", "grid"], run: () => withChart((c) => c.openSettings()) });
  registerCommand({ id: "chart.undo", group: "Chart", title: "Undo drawing", icon: Undo2, shortcut: "⌘Z", run: () => withChart((c) => c.undo()) });
  registerCommand({ id: "chart.redo", group: "Chart", title: "Redo drawing", icon: Redo2, shortcut: "⌘⇧Z", run: () => withChart((c) => c.redo()) });
  registerCommand({ id: "chart.tool.trend", group: "Chart", title: "Draw trend line", icon: Slash, shortcut: "⌥T", run: () => withChart((c) => c.startTool("trend")) });
  registerCommand({ id: "chart.tool.hline", group: "Chart", title: "Draw horizontal line", icon: Minus, shortcut: "⌥H", run: () => withChart((c) => c.startTool("hline")) });
  registerCommand({ id: "chart.tool.fib", group: "Chart", title: "Draw Fib retracement", icon: Rows4, shortcut: "⌥F", run: () => withChart((c) => c.startTool("fibRet")) });
  registerCommand({ id: "chart.tool.measure", group: "Chart", title: "Measure", icon: Ruler, shortcut: "⌥M", run: () => withChart((c) => c.startTool("measure")) });
  registerCommand({ id: "chart.drawings.clear", group: "Chart", title: "Remove all drawings", icon: Slash, run: () => withChart((c) => c.removeAllDrawings()) });
  for (const t of ["candles", "hollow", "bars", "line", "area", "heikin"]) {
    registerCommand({ id: `chart.type.${t}`, group: "Chart", title: `Chart type: ${t === "heikin" ? "Heikin Ashi" : t}`, icon: CandlestickChart, run: () => withChart((c) => c.setChartType(t)) });
  }
  registerCommand({ id: "chart.scale.log", group: "Chart", title: "Log scale", icon: BarChart3Icon, run: () => withChart((c) => c.setScale("log")) });
  registerCommand({ id: "chart.scale.percent", group: "Chart", title: "Percent scale", icon: BarChart3Icon, run: () => withChart((c) => c.setScale("percent")) });
  registerCommand({ id: "chart.scale.normal", group: "Chart", title: "Linear scale", icon: BarChart3Icon, run: () => withChart((c) => c.setScale("normal")) });
  for (const d of INDICATORS) {
    registerCommand({
      id: `chart.ind.${d.name}`,
      group: "Chart",
      title: `Add indicator: ${d.title}`,
      icon: Sigma,
      keywords: [d.name, d.category, ...(d.keywords ?? [])],
      run: () => withChart((c) => c.addIndicator(d.name)),
    });
  }
}
