"use client";

import { create } from "zustand";
import type { DockviewApi } from "dockview-react";
import type { Instrument } from "./types";
import { ANON_LIMITS, GATES_ENABLED, gate, useEntitlements } from "./entitlements";
import { getPanel } from "./panels";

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
  setChannelInstrument: (ch, id) =>
    set((s) => ({ channels: { ...s.channels, [ch]: id } })),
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

let panelSeq = 0;

/**
 * Open a panel by registry id. Enforces the anonymous window limit.
 * `position` follows dockview's addPanel position option.
 */
export function openPanel(
  panelType: string,
  params: Record<string, unknown> = {},
  opts: { title?: string; position?: unknown; floating?: boolean } = {},
) {
  const { api } = useWorkspace.getState();
  const def = getPanel(panelType);
  if (!api || !def) return;
  if (GATES_ENABLED && !useEntitlements.getState().signedIn && api.panels.length >= ANON_LIMITS.panels) {
    if (!gate("multi-panel")) return;
  }
  const id = `${panelType}-${Date.now().toString(36)}-${panelSeq++}`;
  api.addPanel({
    id,
    component: "host",
    title: opts.title ?? def.title,
    params: { panelType, channel: "terra", ...def.defaultParams, ...params },
    ...(opts.position ? { position: opts.position as never } : {}),
    ...(opts.floating ? { floating: true } : {}),
  });
}
