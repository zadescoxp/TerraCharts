"use client";

import { create } from "zustand";

/**
 * Feature gating. Without an account people get a taste: the chart, watchlist
 * and option chain with live data, within ANON_LIMITS. Everything else asks
 * them to sign in. This shapes the app; it is not a security boundary, and the
 * market data routes stay public. Account data is protected on the server.
 *
 * Call `gate(feature)` before doing a gated action: it returns true when the
 * action may proceed, and otherwise opens the sign-in dialog and returns false.
 * AccountMenu sets `signedIn` from the real session.
 */
export type GatedFeature =
  | "extra-indicator"   // more than ANON_LIMITS.indicatorsPerChart on a chart
  | "compare"           // other symbols on a chart
  | "drawings"          // more than ANON_LIMITS.drawings on a market
  | "pro-panel"         // any window outside GUEST_PANELS
  | "multi-panel"       // more than ANON_LIMITS.panels windows open
  | "grid-layout"       // grid presets / splitting into a grid
  | "save-layout"       // saving and loading named workspaces
  | "drawing-sync"      // persisting drawings across devices
  | "alerts"
  | "paper-trading"     // practice orders and algos
  | "options-strategy"; // strategy builder / payoff saving

export const ANON_LIMITS = {
  indicatorsPerChart: 1,
  panels: 3,
  drawings: 3,
} as const;

/** Windows that work without an account. */
export const GUEST_PANELS: readonly string[] = ["chart", "market-watch", "options-chain", "welcome"];

export const FEATURE_COPY: Record<GatedFeature, string> = {
  "extra-indicator": "Sign in to stack more than one indicator on a chart.",
  "compare": "Sign in to compare symbols on one chart.",
  "drawings": "Sign in to draw more on this chart.",
  "pro-panel": "Sign in to use this window.",
  "multi-panel": "Sign in to open more windows at once.",
  "grid-layout": "Sign in to use grid layouts.",
  "save-layout": "Sign in to save and sync your workspaces.",
  "drawing-sync": "Sign in to keep your drawings across devices.",
  "alerts": "Sign in to create alerts.",
  "paper-trading": "Sign in to practise with paper trades and algos.",
  "options-strategy": "Sign in to save option strategies.",
};

interface EntitlementState {
  signedIn: boolean;
  /** The session check has finished, so a missing user really is a guest. */
  resolved: boolean;
  user: { id: string; name: string; email: string; image?: string | null } | null;
  /** Feature that triggered the open sign-in prompt, or null when closed. */
  prompt: GatedFeature | "manual" | null;
  setSession: (user: EntitlementState["user"]) => void;
  openPrompt: (f: GatedFeature | "manual") => void;
  closePrompt: () => void;
}

export const useEntitlements = create<EntitlementState>((set) => ({
  signedIn: false,
  resolved: false,
  user: null,
  prompt: null,
  setSession: (user) => set({ user, signedIn: !!user, resolved: true }),
  openPrompt: (prompt) => set({ prompt }),
  closePrompt: () => set({ prompt: null }),
}));


/** Browser tests of other features set this key. Development builds only. */
const testingWithoutGates = () =>
  process.env.NODE_ENV === "development" && typeof window !== "undefined" && localStorage.getItem("terra.dev.gates") === "off";

/** On unless NEXT_PUBLIC_AUTH_GATES=off. Read at build time. */
export const GATES_ENABLED = process.env.NEXT_PUBLIC_AUTH_GATES !== "off" && !testingWithoutGates();

/** True when no limits apply. Never opens the sign-in dialog. */
export const unlimited = () => useEntitlements.getState().signedIn || !GATES_ENABLED;

export function gate(feature: GatedFeature): boolean {
  if (unlimited()) return true;
  useEntitlements.getState().openPrompt(feature);
  return false;
}

/** True for a visitor without an account, once that is known. Use it to lock what is already on screen. */
export const useGuest = () => useEntitlements((s) => GATES_ENABLED && s.resolved && !s.signedIn);
