"use client";

import type { BackfillResponse, Candle, Instrument, Resolution } from "@/core/types";
import { canStream, subscribeTopic } from "./hub";

/**
 * Live kline stream for one instrument + resolution, over the shared venue
 * socket (see `hub.ts`): any number of charts on the same market share one
 * venue subscription. Returns an unsubscribe function. Signature unchanged
 * from the per-chart version so the chart keeps working.
 *
 * For non-native periods, refresh the full in-progress server rollup. Starting
 * a new minute accumulator mid-bar would erase earlier highs, lows and volume.
 */
export function subscribeKlines(inst: Instrument, res: Resolution, onBar: (c: Candle) => void): () => void {
  if (canStream(inst, "kline", res)) return subscribeTopic(inst, "kline", (e) => e.kline && onBar(e.kline), res);

  const query = new URLSearchParams({ instrument: inst.id, res, limit: "2" });
  const controller = new AbortController();
  let pending = false;
  const refresh = async () => {
    if (pending || document.hidden) return;
    pending = true;
    try {
      const response = await fetch(`/api/backfill/klines?${query}`, { signal: controller.signal, cache: "no-store" });
      if (!response.ok) return;
      const result: BackfillResponse<Candle> = await response.json();
      const last = result.data.at(-1);
      if (last && !controller.signal.aborted) onBar(last);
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
