"use client";

import { getSettings } from "@/core/settings";
import type { Candle } from "@/core/types";
import { RESOLUTION_MS } from "@/core/types";
import { useWorkspace } from "@/core/workspace";
import { subscribeTicker } from "@/data/live/tickers";
import { fire, reachedIn, resolutionFor, step, type Alert } from "./logic";
import { alertText, allAlerts, replaceAlerts, subscribeAlerts } from "./store";

/**
 * Watches live prices for active alerts while the terminal is open. One tab does
 * the work (Web Lock); the others show the result through shared storage. Time
 * spent closed or asleep is checked afterwards from 1-minute (or coarser) candles.
 */
const LAST_KEY = "terra:alerts:checked";
const BEAT_MS = 20_000;
const GAP_MS = 90_000;

const live = () => allAlerts().filter((a) => !a.deleted && a.status === "active");

export function startAlerts(): () => void {
  const stop = new AbortController();
  const run = () =>
    new Promise<void>((release) => {
      const end = watch();
      stop.signal.addEventListener("abort", () => (end(), release()));
    });
  if (navigator.locks) void navigator.locks.request("terra-alerts", { signal: stop.signal }, run).catch(() => {});
  else void run();
  return () => stop.abort();
}

function watch(): () => void {
  const subs = new Map<string, () => void>();

  const check = (instrumentId: string, reading: Partial<Record<"last" | "change24h" | "funding", number>>) => {
    const now = Date.now();
    const changed = live()
      .filter((a) => a.instrumentId === instrumentId)
      .map((a) => step(a, reading[a.metric === "price" ? "last" : a.metric] ?? NaN, now))
      .filter((a) => a !== null);
    replaceAlerts(changed);
    for (const a of changed) if (a.firedAt === now) announce(a);
  };

  const sync = () => {
    const { instruments } = useWorkspace.getState();
    const want = new Set(live().map((a) => a.instrumentId));
    for (const [id, off] of subs) if (!want.has(id)) (off(), subs.delete(id));
    for (const id of want) {
      if (subs.has(id) || !instruments[id]) continue;
      subs.set(id, subscribeTicker(instruments[id], (t) => check(id, t)));
    }
  };

  const beat = () => {
    const now = Date.now();
    const last = Number(localStorage.getItem(LAST_KEY)) || now;
    if (now - last > GAP_MS) void catchUp(last);
    try {
      localStorage.setItem(LAST_KEY, String(now));
    } catch {}
  };

  sync();
  beat();
  const timer = setInterval(beat, BEAT_MS);
  const offs = [subscribeAlerts(sync), useWorkspace.subscribe((s, p) => s.instruments !== p.instruments && sync())];
  return () => {
    clearInterval(timer);
    for (const off of [...offs, ...subs.values()]) off();
  };
}

/** Price levels reached between `last` and now, while nothing was watching. */
async function catchUp(last: number) {
  const now = Date.now();
  for (const a of live().filter((x) => x.metric === "price" && x.armed)) {
    const since = Math.max(last, a.updatedAt);
    const res = resolutionFor(now - since);
    const limit = Math.min(1000, Math.ceil((now - since) / RESOLUTION_MS[res]) + 2);
    try {
      const r = await fetch(`/api/backfill/klines?instrument=${encodeURIComponent(a.instrumentId)}&res=${res}&limit=${limit}`);
      if (!r.ok) continue;
      const bar = reachedIn(a, ((await r.json()) as { data: Candle[] }).data, since);
      const current = live().find((x) => x.id === a.id);
      if (!bar || !current?.armed || current.updatedAt !== a.updatedAt) continue;
      const fired = fire(current, a.value, bar.time, Date.now());
      replaceAlerts([fired]);
      announce(fired);
    } catch {
      // No history right now. Live prices still count.
    }
  }
}

function announce(a: Alert) {
  const s = getSettings();
  if (s.alertSound) chime(s.alertVolume / 100);
  if (s.alertDesktop && !document.hasFocus() && "Notification" in window && Notification.permission === "granted") {
    const n = new Notification(a.label, { body: [alertText(a, true), a.note].filter(Boolean).join("\n"), tag: a.id, icon: "/icon.svg" });
    n.onclick = () => (window.focus(), n.close());
  }
}

let audio: AudioContext | undefined;
/** Two soft notes. Browsers allow sound only after the first click or key on the page. */
export function chime(volume: number) {
  try {
    audio ??= new AudioContext();
    void audio.resume();
    for (const [at, hz] of [[0, 880], [0.14, 1318.5]]) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      const t = audio.currentTime + at;
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume * 0.4), t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
      osc.connect(gain).connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.6);
    }
  } catch {} // no audio device
}
