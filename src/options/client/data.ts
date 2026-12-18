"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { BackfillResponse, OptionQuote } from "@/core/types";
import type { FlowVenue, OptionChainResponse, OptionTradesResponse, OptionVenue, UnderlyingInfo } from "../types";

/* ------------------------------------------------------------------ */
/* Shared, ref-counted pollers: every panel on the same base shares one */
/* fetch loop, and loops stop when no panel is watching.               */
/* ------------------------------------------------------------------ */

export interface Remote<T> {
  data?: T;
  error?: string;
  loading: boolean;
  updated?: number;
}

class Poller<T> {
  state: Remote<T> = { loading: true };
  private subs = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inflight = false;
  constructor(private url: string, private everyMs: number) {}

  subscribe = (l: () => void) => {
    this.subs.add(l);
    if (this.subs.size === 1) void this.tick();
    return () => {
      this.subs.delete(l);
      if (!this.subs.size && this.timer) {
        clearTimeout(this.timer);
        this.timer = null;
      }
    };
  };

  get = () => this.state;

  refresh = () => void this.tick();

  private set(p: Partial<Remote<T>>) {
    this.state = { ...this.state, ...p };
    this.subs.forEach((l) => l());
  }

  private async tick() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.inflight && (typeof document === "undefined" || document.visibilityState !== "hidden" || !this.state.data)) {
      this.inflight = true;
      try {
        const r = await fetch(this.url);
        const j = await r.json();
        if (!r.ok && !j?.quotes) throw new Error(j?.error ?? `HTTP ${r.status}`);
        this.set({ data: j as T, error: undefined, loading: false, updated: Date.now() });
      } catch (e) {
        this.set({ error: (e as Error).message, loading: false });
      } finally {
        this.inflight = false;
      }
    }
    if (this.subs.size && this.everyMs > 0) this.timer = setTimeout(() => void this.tick(), this.everyMs);
  }
}

const pollers = new Map<string, Poller<unknown>>();
function poller<T>(url: string, everyMs: number) {
  let p = pollers.get(url) as Poller<T> | undefined;
  if (!p) {
    p = new Poller<T>(url, everyMs);
    pollers.set(url, p as Poller<unknown>);
  }
  return p;
}

const EMPTY: Remote<never> = { loading: true };

function usePoller<T>(url: string | null, everyMs: number): Remote<T> & { refresh: () => void } {
  const p = url ? poller<T>(url, everyMs) : null;
  const state = useSyncExternalStore(
    p ? p.subscribe : noopSub,
    p ? p.get : () => EMPTY as Remote<T>,
    () => EMPTY as Remote<T>,
  );
  return { ...state, refresh: p ? p.refresh : () => {} };
}
const noopSub = () => () => {};

/** Chain refresh cadence; the server caches for ~8 s. */
export const CHAIN_POLL_MS = 10_000;

/** Full multi-venue chain for a base, shared and live-refreshed. */
export function useChain(base: string) {
  return usePoller<OptionChainResponse>(`/api/options/chain?base=${encodeURIComponent(base)}`, CHAIN_POLL_MS);
}

/** Chain quotes filtered to the selected venues. */
export function useQuotes(base: string, venues: OptionVenue[] | undefined) {
  const chain = useChain(base);
  const quotes = useMemo<OptionQuote[]>(() => {
    const all = chain.data?.quotes ?? [];
    if (!venues || !venues.length) return all;
    const set = new Set<string>(venues);
    return all.filter((q) => set.has(q.venue));
  }, [chain.data, venues]);
  return { ...chain, quotes, spot: chain.data?.spot ?? NaN };
}

export function useUnderlyings() {
  return usePoller<UnderlyingInfo[]>(`/api/options/underlyings`, 0);
}

/** Fetch a history (backfill) route. */
export async function fetchHistory<T>(params: Record<string, string | number | undefined>): Promise<BackfillResponse<T>> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) qs.set(k, String(v));
  const r = await fetch(`/api/options/history?${qs}`);
  const j = await r.json();
  if (!r.ok) throw new Error(j?.error ?? `HTTP ${r.status}`);
  return j as BackfillResponse<T>;
}

/** Option prints from one venue in [since, end]. */
export const fetchTrades = (venue: FlowVenue, p: { base: string; end: number; since: number; limit: number; minPremium: number }) =>
  fetchHistory({ kind: "trades", venue, ...p }) as Promise<OptionTradesResponse>;

/** Current time, refreshed every `ms` (keeps render pure). */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}
