"use client";

import { create } from "zustand";
import type { Instrument } from "@/core/types";

/**
 * Cmd/Ctrl+K palette state. `pickInstrument` opens it in instrument-only mode
 * and resolves with the chosen instrument, so any panel header can reuse it.
 */
interface PaletteState {
  open: boolean;
  mode: "all" | "instrument";
  onPick: ((i: Instrument) => void) | null;
  /** Restrict instrument mode to kinds, e.g. ["perp","future"]. */
  kinds: Instrument["kind"][] | null;
  show: () => void;
  hide: () => void;
  pickInstrument: (onPick: (i: Instrument) => void, kinds?: Instrument["kind"][]) => void;
}

export const usePalette = create<PaletteState>((set) => ({
  open: false,
  mode: "all",
  onPick: null,
  kinds: null,
  show: () => set({ open: true, mode: "all", onPick: null, kinds: null }),
  hide: () => set({ open: false, onPick: null }),
  pickInstrument: (onPick, kinds) => set({ open: true, mode: "instrument", onPick, kinds: kinds ?? null }),
}));
