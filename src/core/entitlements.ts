"use client";

import { create } from "zustand";

/**
 * Feature gating. Anyone can open the terminal, see data and charts, and add
 * one indicator. Anything beyond that asks the visitor to sign in.
 *
 * Call `gate(feature)` before doing a gated action: it returns true when the
 * action may proceed, and otherwise opens the sign-in dialog and returns false.
 * The auth workstream sets `signedIn` from the real session.
 */
export type GatedFeature =
  | "extra-indicator"   // more than ANON_LIMITS.indicatorsPerChart on a chart
  | "multi-panel"       // more than ANON_LIMITS.panels windows open
  | "grid-layout"       // grid presets / splitting into a grid
  | "save-layout"       // saving and loading named workspaces
  | "drawing-sync"      // persisting drawings across devices
  | "alerts"
  | "options-strategy"; // strategy builder / payoff saving

export const ANON_LIMITS = {
  indicatorsPerChart: 1,
  panels: 3,
} as const;

export const FEATURE_COPY: Record<GatedFeature, string> = {
  "extra-indicator": "Sign in to stack more than one indicator on a chart.",
  "multi-panel": "Sign in to open more windows at once.",
  "grid-layout": "Sign in to use grid layouts.",
  "save-layout": "Sign in to save and sync your workspaces.",
  "drawing-sync": "Sign in to keep your drawings across devices.",
  "alerts": "Sign in to create alerts.",
  "options-strategy": "Sign in to save option strategies.",
};

interface EntitlementState {
  signedIn: boolean;
  user: { id: string; name: string; email: string; image?: string | null } | null;
  /** Feature that triggered the open sign-in prompt, or null when closed. */
  prompt: GatedFeature | "manual" | null;
  setSession: (user: EntitlementState["user"]) => void;
  openPrompt: (f: GatedFeature | "manual") => void;
  closePrompt: () => void;
}

export const useEntitlements = create<EntitlementState>((set) => ({
  signedIn: false,
  user: null,
  prompt: null,
  setSession: (user) => set({ user, signedIn: !!user }),
  openPrompt: (prompt) => set({ prompt }),
  closePrompt: () => set({ prompt: null }),
}));


/**
 * Gates are OFF unless NEXT_PUBLIC_AUTH_GATES=on (testing phase). All gate
 * points stay wired; flip the env var to enforce sign-in again.
 */
export const GATES_ENABLED = process.env.NEXT_PUBLIC_AUTH_GATES === "on";

export function gate(feature: GatedFeature): boolean {
  const s = useEntitlements.getState();
  if (s.signedIn || !GATES_ENABLED) return true;
  s.openPrompt(feature);
  return false;
}
