"use client";

import { useEffect } from "react";
import { create } from "zustand";
import type { Instrument, MarketTicker } from "@/core/types";
import { useWorkspace } from "@/core/workspace";
import { subscribeTopic } from "./hub";

/**
 * Market tickers for every perp/future: a whole-universe REST snapshot
 * (`/api/markets/tickers`, polled while any panel needs it) patched in real
 * time by the shared venue sockets for the rows panels actually show.
 * Live patches are buffered and flushed ~4×/s so a busy table renders calmly.
 */

interface TickerState {
  byId: Record<string, MarketTicker>;
  /** Last snapshot time (ms), 0 until the first one lands. */
  snapshotAt: number;
  /** Ids with a live socket subscription right now. */
  live: Record<string, number>;
}

export const useTickers = create<TickerState>(() => ({ byId: {}, snapshotAt: 0, live: {} }));

export function useTicker(id: string | undefined): MarketTicker | undefined {
  return useTickers((s) => (id ? s.byId[id] : undefined));
}

// ---------------------------------------------------------------- snapshot poller

let pollers = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let inflight = false;
const POLL_MS = 15_000;

async function pollOnce() {
  if (inflight) return;
  inflight = true;
  try {
    const r = await fetch("/api/markets/tickers");
    if (!r.ok) return;
    const list = (await r.json()) as MarketTicker[];
    useTickers.setState((s) => {
      const byId: Record<string, MarketTicker> = { ...s.byId };
      for (const t of list) {
        // Rows with a live socket keep their fresher price fields.
        const lf = s.live[t.instrumentId] ? liveFields[t.instrumentId] : undefined;
        byId[t.instrumentId] = lf ? { ...t, ...lf } : t;
      }
      return { byId, snapshotAt: Date.now() };
    });
  } catch {
    /* offline: keep last snapshot */
  } finally {
    inflight = false;
  }
}

function loop() {
  timer = setTimeout(async () => {
    if (document.visibilityState === "visible") await pollOnce();
    if (pollers > 0) loop();
  }, POLL_MS);
}

/** Keep the universe snapshot fresh while the calling component is mounted. */
export function useTickerSnapshot() {
  useEffect(() => {
    if (pollers++ === 0) {
      void pollOnce();
      loop();
    }
    return () => {
      if (--pollers === 0) clearTimeout(timer);
    };
  }, []);
}

// ---------------------------------------------------------------- live patches

let pending: Record<string, Partial<MarketTicker>> = {};
/** Latest fields received live per instrument; they win over the (older) REST snapshot. */
const liveFields: Record<string, Partial<MarketTicker>> = {};
let flushTimer: ReturnType<typeof setTimeout> | undefined;

function queue(id: string, patch: Partial<MarketTicker>) {
  pending[id] = { ...pending[id], ...patch };
  liveFields[id] = { ...liveFields[id], ...patch };
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = undefined;
    const batch = pending;
    pending = {};
    useTickers.setState((s) => {
      const byId = { ...s.byId };
      for (const [k, p] of Object.entries(batch)) {
        const prev = byId[k];
        // Until the snapshot lands, a mark-only patch must not invent a last price.
        byId[k] = { ...(prev ?? { instrumentId: k, last: p.last ?? p.mark ?? NaN, time: Date.now() }), ...p } as MarketTicker;
      }
      return { byId };
    });
  }, 250);
}

/** Subscribe one instrument's ticker on its venue socket. Returns unsubscribe. */
export function subscribeTicker(inst: Instrument, onUpdate?: (t: Partial<MarketTicker>) => void): () => void {
  useTickers.setState((s) => ({ live: { ...s.live, [inst.id]: (s.live[inst.id] ?? 0) + 1 } }));
  const off = subscribeTopic(inst, "ticker", (e) => {
    if (!e.ticker) return;
    queue(inst.id, e.ticker);
    onUpdate?.(e.ticker);
  });
  return () => {
    off();
    useTickers.setState((s) => {
      const live = { ...s.live };
      if (--live[inst.id] <= 0) {
        delete live[inst.id];
        delete liveFields[inst.id];
      }
      return { live };
    });
  };
}

/** Stream live tickers for a set of instrument ids while mounted (ids must already be in the instrument cache). */
export function useLiveTickers(ids: string[]) {
  const instruments = useWorkspace((s) => s.instruments);
  const key = ids.join(",");
  useEffect(() => {
    const offs = key
      .split(",")
      .filter(Boolean)
      .map((id) => instruments[id])
      .filter(Boolean)
      .map((i) => subscribeTicker(i));
    return () => offs.forEach((f) => f());
    // instruments only matter once loaded; key drives resubscription.
  }, [key, instruments[ids[0] ?? ""] === undefined]); // eslint-disable-line react-hooks/exhaustive-deps
}
