"use client";

import { RESOLUTION_MS, type Candle, type Instrument, type Resolution } from "@/core/types";
import { canStream, subscribeTopic } from "./hub";

/**
 * Live kline stream for one instrument + resolution, over the shared venue
 * socket (see `hub.ts`): any number of charts on the same market share one
 * venue subscription. Returns an unsubscribe function. Signature unchanged
 * from the per-chart version so the chart keeps working.
 *
 * When the venue cannot stream this resolution (e.g. Gate 3m, Hyperliquid 6h),
 * the 1m stream is aggregated into bars of the requested size instead.
 */
export function subscribeKlines(inst: Instrument, res: Resolution, onBar: (c: Candle) => void): () => void {
  if (canStream(inst, "kline", res)) return subscribeTopic(inst, "kline", (e) => e.kline && onBar(e.kline), res);

  // Fallback: roll 1m bars up into `res` buckets.
  const step = RESOLUTION_MS[res];
  let cur: Candle | null = null;
  const minuteClosed = new Map<number, Candle>(); // per-minute latest, for the open bucket
  return subscribeTopic(
    inst,
    "kline",
    (e) => {
      const k = e.kline;
      if (!k) return;
      const bucket = Math.floor(k.time / step) * step;
      if (!cur || cur.time !== bucket) {
        minuteClosed.clear();
        cur = null;
      }
      minuteClosed.set(k.time, k);
      const mins = [...minuteClosed.values()].sort((a, b) => a.time - b.time);
      cur = {
        time: bucket,
        open: cur?.open ?? mins[0].open,
        high: Math.max(...mins.map((m) => m.high), cur?.high ?? -Infinity),
        low: Math.min(...mins.map((m) => m.low), cur?.low ?? Infinity),
        close: k.close,
        volume: mins.reduce((s, m) => s + m.volume, 0),
        turnover: mins.reduce((s, m) => s + (m.turnover ?? 0), 0),
      };
      onBar(cur);
    },
    "1m",
  );
}

