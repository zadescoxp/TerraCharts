"use client";

import { create } from "zustand";

/**
 * Two places beside the windows: a panel along the bottom and one down the
 * side. What opens there leaves every window in view. A panel says where it
 * belongs with `dock` in its definition.
 */
export type DockSide = "bottom" | "side";
export interface DockState {
  open: boolean;
  /** Height or width in pixels, once the person has chosen one. */
  size?: number;
  params: Record<string, unknown>;
}
type Docks = Record<DockSide, DockState>;

const KEY = "terra:docks:v1";

function read(): Docks {
  let saved: Partial<Record<DockSide, Partial<DockState>>> | null = null;
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
  } catch {} // storage disabled or unreadable
  const one = (d: Partial<DockState> | undefined): DockState => ({
    open: d?.open === true,
    size: typeof d?.size === "number" && d.size > 0 ? d.size : undefined,
    params: d?.params && typeof d.params === "object" ? d.params : {},
  });
  return { bottom: one(saved?.bottom), side: one(saved?.side) };
}

export const useDocks = create<Docks>(read);

function patch(side: DockSide, p: Partial<DockState>) {
  useDocks.setState((s) => ({ [side]: { ...s[side], ...p } }));
  try {
    localStorage.setItem(KEY, JSON.stringify(useDocks.getState()));
  } catch {} // keep it for this visit
}

export const openDock = (side: DockSide, params: Record<string, unknown> = {}) =>
  patch(side, { open: true, params: { ...useDocks.getState()[side].params, ...params } });
export const closeDock = (side: DockSide) => patch(side, { open: false });
export const resizeDock = (side: DockSide, size: number | undefined) => patch(side, { size });
export const updateDock = (side: DockSide, params: Record<string, unknown>) =>
  patch(side, { params: { ...useDocks.getState()[side].params, ...params } });

/** Open or close what lives in a dock. */
export const toggleDock = (side: DockSide, open: () => void) => (useDocks.getState()[side].open ? closeDock(side) : open());
