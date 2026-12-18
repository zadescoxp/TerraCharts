"use client";

import type { Resolution } from "@/core/types";

/**
 * The chart window the user last interacted with. ⌘K chart commands and
 * keyboard shortcuts act on it. Kept free of KLineChart imports so the
 * command palette stays light.
 */
export interface ChartController {
  panelId: string;
  openIndicators: () => void;
  addIndicator: (name: string) => void;
  startTool: (toolId: string) => void;
  setResolution: (r: Resolution) => void;
  setChartType: (t: string) => void;
  setScale: (s: "normal" | "log" | "percent") => void;
  screenshot: () => void;
  openSettings: () => void;
  openCompare: () => void;
  undo: () => void;
  redo: () => void;
  removeAllDrawings: () => void;
}

let active: ChartController | null = null;
const all = new Map<string, ChartController>();

export function registerChart(c: ChartController) {
  all.set(c.panelId, c);
  if (!active) active = c;
  return () => {
    all.delete(c.panelId);
    if (active?.panelId === c.panelId) active = all.values().next().value ?? null;
  };
}

export function setActiveChart(panelId: string) {
  active = all.get(panelId) ?? active;
}

export function activeChart() {
  return active;
}

export function isActiveChart(panelId: string) {
  return active?.panelId === panelId;
}
