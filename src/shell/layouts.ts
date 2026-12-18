"use client";

import type { DockviewApi } from "dockview-react";
import { Columns2, Grid2x2, LayoutPanelLeft, Rows2, type LucideIcon } from "lucide-react";
import { getPanel } from "@/core/panels";
import { isPhone } from "@/core/phone";

let seq = 0;
const nid = (t: string) => `${t}-${Date.now().toString(36)}-${seq++}`;

function add(
  api: DockviewApi,
  panelType: string,
  params: Record<string, unknown> = {},
  position?: Parameters<DockviewApi["addPanel"]>[0]["position"],
) {
  const def = getPanel(panelType) ?? getPanel("welcome");
  if (!def) return undefined;
  return api.addPanel({
    id: nid(def.id),
    component: "host",
    title: def.title,
    params: { panelType: def.id, channel: "terra", ...def.defaultParams, ...params },
    // On a phone every window is a tab of the same full-screen group.
    ...(position && !isPhone() ? { position } : {}),
  });
}

/** First-visit layout: stays within the anonymous window limit (3). */
export function applyDefaultLayout(api: DockviewApi) {
  api.clear();
  const chart = add(api, "chart");
  if (!chart) return;
  const side = getPanel("market-watch") ? "market-watch" : "welcome";
  add(api, side, {}, { referencePanel: chart.id, direction: "right" });
  if (getPanel("options-chain")) add(api, "options-chain", {}, { referencePanel: chart.id, direction: "below" });
  chart.api.setActive();
  if (isPhone()) return;
  // Give the chart most of the width.
  try {
    chart.group.api.setSize({ width: Math.round(api.width * 0.72) });
  } catch {
    /* sizing is best-effort */
  }
}

export const GRID_PRESETS: { id: string; title: string; icon: LucideIcon }[] = [
  { id: "2col", title: "2 charts side by side", icon: Columns2 },
  { id: "2row", title: "2 charts stacked", icon: Rows2 },
  { id: "2x2", title: "2 × 2 charts", icon: Grid2x2 },
  { id: "1+2", title: "1 large + 2 small", icon: LayoutPanelLeft },
];

const CHANNELS = ["terra", "teal", "violet", "amber"];

export function applyGridPreset(api: DockviewApi, id: string) {
  api.clear();
  const p = (i: number) => ({ channel: CHANNELS[i] });
  const a = add(api, "chart", p(0))!;
  switch (id) {
    case "2col":
      add(api, "chart", p(1), { referencePanel: a.id, direction: "right" });
      break;
    case "2row":
      add(api, "chart", p(1), { referencePanel: a.id, direction: "below" });
      break;
    case "2x2": {
      const b = add(api, "chart", p(1), { referencePanel: a.id, direction: "right" })!;
      add(api, "chart", p(2), { referencePanel: a.id, direction: "below" });
      add(api, "chart", p(3), { referencePanel: b.id, direction: "below" });
      break;
    }
    case "1+2": {
      const b = add(api, "chart", p(1), { referencePanel: a.id, direction: "right" })!;
      add(api, "chart", p(2), { referencePanel: b.id, direction: "below" });
      break;
    }
  }
}
