"use client";

import { INTRO_ALWAYS_KEY } from "@/shell/introKey";
import { useWorkspace } from "./workspace";
import { synced } from "./synced";

/** App-wide preferences. A chart window may override the chart ones for itself. */
export interface Settings {
  updatedAt: number;
  displayName: string;
  avatarColor: string;
  upColor: string;
  downColor: string;
  grid: boolean;
  lastPriceLine: boolean;
  highLowMarks: boolean;
  /** IANA zone or "local". Used by charts and the clock. */
  timezone: string;
  /** Single-letter drawing shortcuts. */
  toolKeys: boolean;
  alertSound: boolean;
  /** 0–100 */
  alertVolume: number;
  alertDesktop: boolean;
  /** Play the full opening animation on the first visit only, or every time. */
  intro: "first" | "always";
}

export const DEFAULT_APP_SETTINGS: Settings = {
  updatedAt: 0,
  displayName: "",
  avatarColor: "#1a7cff",
  upColor: "#22c58b",
  downColor: "#f4475f",
  grid: true,
  lastPriceLine: true,
  highLowMarks: true,
  timezone: "UTC",
  toolKeys: true,
  alertSound: true,
  alertVolume: 60,
  alertDesktop: false,
  intro: "first",
};

const CHART_KEYS = ["upColor", "downColor", "grid", "lastPriceLine", "highLowMarks", "timezone"] as const;
const HEX = /^#[0-9a-f]{6}$/i;

export const ZONES = [
  "UTC", "local", "America/New_York", "America/Chicago", "America/Los_Angeles", "Europe/London", "Europe/Berlin",
  "Asia/Dubai", "Asia/Kolkata", "Asia/Singapore", "Asia/Hong_Kong", "Asia/Tokyo", "Australia/Sydney",
];
export const zoneLabel = (z: string) => (z === "local" ? "This device" : z.replace(/^.*\//, "").replace(/_/g, " "));
export const zoneOf = (z: string) => (z === "local" ? Intl.DateTimeFormat().resolvedOptions().timeZone : z);

export function parseSettings(v: unknown): Settings | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const raw = v as Record<string, unknown>;
  const out = { ...DEFAULT_APP_SETTINGS };
  for (const k of Object.keys(out) as (keyof Settings)[]) {
    if (typeof raw[k] === typeof out[k]) (out as Record<string, unknown>)[k] = raw[k];
  }
  for (const k of ["upColor", "downColor", "avatarColor"] as const) if (!HEX.test(out[k])) out[k] = DEFAULT_APP_SETTINGS[k];
  if (!ZONES.includes(out.timezone)) out.timezone = "UTC";
  if (out.intro !== "always") out.intro = "first";
  out.alertVolume = Math.min(100, Math.max(0, out.alertVolume)) || 0;
  out.displayName = out.displayName.slice(0, 60);
  return out;
}

const store = synced<Settings>({
  storage: "terra:settings:v1",
  pref: "settings",
  initial: DEFAULT_APP_SETTINGS,
  parse: parseSettings,
  merge: (a, b) => (b.updatedAt > a.updatedAt ? b : a),
  guest: "if-new",
});

export const getSettings = () => store.use.getState().value;
export function useSettings<R>(pick: (s: Settings) => R): R {
  return store.use((s) => pick(s.value));
}

export function setSettings(patch: Partial<Settings>) {
  store.set((s) => ({ ...s, ...patch, updatedAt: Date.now() }));
  // A new default should show everywhere, so open charts drop their own value for it.
  const keys = CHART_KEYS.filter((k) => k in patch);
  if (!keys.length) return;
  for (const p of useWorkspace.getState().api?.panels ?? []) {
    const own = p.params?.settings as Record<string, unknown> | undefined;
    if (!own || !keys.some((k) => k in own)) continue;
    p.api.updateParameters({ ...p.params, settings: Object.fromEntries(Object.entries(own).filter(([k]) => !(keys as readonly string[]).includes(k))) });
  }
}

/** Colours on the page follow the settings; charts read them directly. */
function apply(s: Settings) {
  const css = document.documentElement.style;
  for (const [name, color] of [["up", s.upColor], ["down", s.downColor]]) {
    css.setProperty(`--color-${name}`, color);
    css.setProperty(`--color-${name}-soft`, `color-mix(in srgb, ${color} 14%, transparent)`);
  }
  try {
    if (s.intro === "always") localStorage.setItem(INTRO_ALWAYS_KEY, "1");
    else localStorage.removeItem(INTRO_ALWAYS_KEY);
  } catch {}
}
if (typeof window !== "undefined") {
  apply(getSettings());
  store.use.subscribe((s, prev) => s.value !== prev.value && apply(s.value));
}
