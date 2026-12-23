"use client";

import { create } from "zustand";
import type { DockviewApi } from "dockview-react";
import type { Instrument } from "./types";
import { ANON_LIMITS, GUEST_PANELS, gate } from "./entitlements";
import { closeDock, openDock } from "./docks";
import { getPanel } from "./panels";
import { isPhone } from "./phone";

/**
 * Link groups: like pro terminals, panels share a colour channel. Changing the
 * instrument in one linked panel changes it in every panel of the same colour.
 * Panels with channel `null` are unlinked.
 */
export const LINK_CHANNELS = ["terra", "teal", "violet", "amber"] as const;
export type LinkChannel = (typeof LINK_CHANNELS)[number];

export const DEFAULT_INSTRUMENT_ID = "binance:perp:BTCUSDT";

interface WorkspaceState {
  api: DockviewApi | null;
  setApi: (api: DockviewApi | null) => void;
  /** Current instrument id per link channel. */
  channels: Record<LinkChannel, string>;
  setChannelInstrument: (ch: LinkChannel, id: string) => void;
  /** Cache of instruments the client has resolved, keyed by id. */
  instruments: Record<string, Instrument>;
  putInstruments: (list: Instrument[]) => void;
  /** Underlying for options panels per channel (BTC, ETH, SOL ...). */
  optionsUnderlying: Record<LinkChannel, string>;
  setOptionsUnderlying: (ch: LinkChannel, base: string) => void;
}

export const useWorkspace = create<WorkspaceState>((set) => ({
  api: null,
  setApi: (api) => set({ api }),
  channels: {
    terra: DEFAULT_INSTRUMENT_ID,
    teal: "binance:perp:ETHUSDT",
    violet: "binance:perp:SOLUSDT",
    amber: "bybit:perp:NVDAUSDT",
  },
  setChannelInstrument: (ch, id) => {
    set((s) => ({ channels: { ...s.channels, [ch]: id } }));
    if (isPhone()) showChart(ch);
  },
  instruments: {},
  putInstruments: (list) =>
    set((s) => {
      const next = { ...s.instruments };
      for (const i of list) next[i.id] = i;
      return { instruments: next };
    }),
  optionsUnderlying: { terra: "BTC", teal: "ETH", violet: "SOL", amber: "BTC" },
  setOptionsUnderlying: (ch, base) =>
    set((s) => ({ optionsUnderlying: { ...s.optionsUnderlying, [ch]: base } })),
}));

/** A phone shows one window, so picking a market anywhere has to bring up its chart. */
function showChart(ch: LinkChannel) {
  const api = useWorkspace.getState().api;
  const charts = api?.panels.filter((p) => p.params?.panelType === "chart") ?? [];
  const linked = charts.find((p) => (p.params?.channel ?? "terra") === ch);
  if (linked) linked.api.setActive();
  else openPanel("chart", { channel: ch });
}

let panelSeq = 0;

/**
 * Open a panel by registry id. Enforces what guests may open. A panel with a
 * dock opens there, unless `window` asks for a window.
 * `position` follows dockview's addPanel position option.
 */
export function openPanel(
  panelType: string,
  params: Record<string, unknown> = {},
  opts: { title?: string; position?: unknown; floating?: boolean; window?: boolean } = {},
) {
  const { api } = useWorkspace.getState();
  const def = getPanel(panelType);
  if (!api || !def) return;
  if (!GUEST_PANELS.includes(panelType) && !gate("pro-panel")) return;
  const phone = isPhone();
  if (def.dock && !opts.window && !(phone && def.dock === "side")) return openDock(def.dock, params);
  if (phone && def.dock) closeDock("bottom"); // no room for both
  // With one window on screen a second copy would only be in the way.
  const same = phone ? api.panels.find((p) => p.params?.panelType === panelType) : undefined;
  if (same) {
    if (Object.keys(params).length) same.api.updateParameters({ ...same.params, ...params });
    return same.api.setActive();
  }
  if (api.panels.length >= ANON_LIMITS.panels && !gate("multi-panel")) return;
  const id = `${panelType}-${Date.now().toString(36)}-${panelSeq++}`;
  api.addPanel({
    id,
    component: "host",
    title: opts.title ?? def.title,
    params: { panelType, channel: "terra", ...def.defaultParams, ...params },
    ...(opts.position && !phone ? { position: opts.position as never } : {}),
    ...(opts.floating && !phone ? { floating: true } : {}),
  });
}
