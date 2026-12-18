"use client";

import type { BackfillResponse, Candle, Instrument, Resolution } from "@/core/types";
import { canStream, subscribeTopic } from "./hub";

/**
 * Live kline stream for one instrument + resolution, over the shared venue
 * socket (see `hub.ts`): any number of charts on the same market share one
 * venue subscription. Returns an unsubscribe function. Signature unchanged
 * from the per-chart version so the chart keeps working.
 *
 * `onGap` fires when bars may have been missed (reconnect, or a tab hidden for
 * longer than the polled window); the caller refills them.
 *
 * For non-native periods, refresh the full in-progress server rollup. Starting
 * a new minute accumulator mid-bar would erase earlier highs, lows and volume.
 */
export function subscribeKlines(inst: Instrument, res: Resolution, onBar: (c: Candle) => void, onGap?: () => void): () => void {
  if (canStream(inst, "kline", res)) return subscribeTopic(inst, "kline", (e) => (e.gap ? onGap?.() : e.kline && onBar(e.kline)), res);

  const query = new URLSearchParams({ instrument: inst.id, res, limit: "2" });
  const controller = new AbortController();
  let pending = false;
  let seen = 0;
  const refresh = async () => {
    if (pending || document.hidden) return;
    pending = true;
    try {
      const response = await fetch(`/api/backfill/klines?${query}`, { signal: controller.signal, cache: "no-store" });
      if (!response.ok) return;
      const result: BackfillResponse<Candle> = await response.json();
      const last = result.data.at(-1);
      if (!last || controller.signal.aborted) return;
      const missed = seen > 0 && result.data[0].time > seen;
      seen = last.time;
      if (missed) onGap?.();
      onBar(last);
    } catch {
      // Retain the last complete update during a network outage.
    } finally {
      pending = false;
    }
  };
  const timer = setInterval(refresh, 10_000);
  return () => {
    controller.abort();
    clearInterval(timer);
  };
}
