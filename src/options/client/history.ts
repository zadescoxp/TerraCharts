"use client";

import { useEffect, useMemo, useState } from "react";
import type { Candle, OptionQuote, SeriesPoint } from "@/core/types";
import { chainMetrics, type ChainMetrics, type MetricKey } from "../analytics";
import { fetchHistory, useNow } from "./data";
import { subscribeDeribit } from "./deribitWs";

export interface SeriesState {
  data: SeriesPoint[];
  loading: boolean;
  error?: string;
  source?: string;
}

/** Live chain metrics, recomputed when the chain refreshes. */
export function useChainMetrics(quotes: OptionQuote[]): ChainMetrics | null {
  return useMemo(() => (quotes.length ? chainMetrics(quotes) : null), [quotes]);
}

/** Result keyed by request, so a new request reads as "loading" without a reset render. */
interface Keyed<T> {
  key: string;
  data: T[];
  error?: string;
  source?: string;
}

/**
 * Backfill a snapshotted chain metric, then append the live value computed
 * from the current chain (so the line always ends "now").
 */
export function useMetricHistory(base: string, key: MetricKey, res: "5m" | "1h" | "1d", limit: number, live?: number): SeriesState {
  const reqKey = `${base}|${key}|${res}|${limit}`;
  const [st, setSt] = useState<Keyed<SeriesPoint>>({ key: "", data: [] });
  const now = useNow(30_000);
  useEffect(() => {
    let alive = true;
    const load = () =>
      fetchHistory<SeriesPoint>({ kind: "metric", base, key, res, limit })
        .then((r) => alive && setSt({ key: reqKey, data: r.data, source: r.source }))
        .catch((e) => alive && setSt({ key: reqKey, data: [], error: (e as Error).message }));
    void load();
    const id = setInterval(load, 5 * 60_000); // pick up new snapshots
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [base, key, res, limit, reqKey]);
  return useMemo(() => {
    const cur = st.key === reqKey;
    const data = cur ? st.data : [];
    const out: SeriesState = { data, loading: !cur, error: cur ? st.error : undefined, source: cur ? st.source : undefined };
    if (live === undefined || !Number.isFinite(live) || !cur) return out;
    return { ...out, data: [...data.filter((p) => p.time < now - 60_000), { time: now, value: live }] };
  }, [st, reqKey, live, now]);
}

const DVOL_CH = (base: string) => `deribit_volatility_index.${base.toLowerCase()}_usd`;

/** DVOL candles (backfilled) with live updates from Deribit's WebSocket. */
export function useDvol(base: string, res: "1h" | "1d", limit: number) {
  const reqKey = `${base}|${res}|${limit}`;
  const supported = base === "BTC" || base === "ETH";
  const [st, setSt] = useState<Keyed<Candle>>({ key: "", data: [] });
  useEffect(() => {
    if (!supported) return;
    let alive = true;
    fetchHistory<Candle>({ kind: "dvol", base, res, limit })
      .then((r) => alive && setSt({ key: reqKey, data: r.data }))
      .catch((e) => alive && setSt({ key: reqKey, data: [], error: (e as Error).message }));
    const step = res === "1h" ? 3600_000 : 864e5;
    const off = subscribeDeribit(DVOL_CH(base), (d) => {
      const { volatility, timestamp } = d as { volatility: number; timestamp: number };
      if (!alive) return;
      setSt((s) => {
        if (s.key !== reqKey || !s.data.length) return s;
        const t = Math.floor(timestamp / step) * step;
        const last = s.data[s.data.length - 1];
        if (t > last.time) return { ...s, data: [...s.data, { time: t, open: volatility, high: volatility, low: volatility, close: volatility, volume: 0 }] };
        if (t === last.time) {
          const n = { ...last, close: volatility, high: Math.max(last.high, volatility), low: Math.min(last.low, volatility) };
          return { ...s, data: [...s.data.slice(0, -1), n] };
        }
        return s;
      });
    });
    return () => {
      alive = false;
      off();
    };
  }, [base, res, limit, supported, reqKey]);
  if (!supported) return { data: [] as Candle[], loading: false, error: "DVOL is published for BTC and ETH" };
  const cur = st.key === reqKey;
  return { data: cur ? st.data : [], loading: !cur, error: cur ? st.error : undefined };
}

/** Realised vol history (decimal). */
export function useRealisedVol(base: string, window: number, days: number): SeriesState {
  const reqKey = `${base}|${window}|${days}`;
  const [st, setSt] = useState<Keyed<SeriesPoint>>({ key: "", data: [] });
  useEffect(() => {
    let alive = true;
    fetchHistory<SeriesPoint>({ kind: "rv", base, window, days })
      .then((r) => alive && setSt({ key: reqKey, data: r.data, source: r.source }))
      .catch((e) => alive && setSt({ key: reqKey, data: [], error: (e as Error).message }));
    return () => {
      alive = false;
    };
  }, [base, window, days, reqKey]);
  const cur = st.key === reqKey;
  return { data: cur ? st.data : [], loading: !cur, error: cur ? st.error : undefined, source: cur ? st.source : undefined };
}
