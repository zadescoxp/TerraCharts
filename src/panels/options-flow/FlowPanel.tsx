"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import type { PanelProps } from "@/core/panels";
import { fetchTrades, useNow } from "@/options/client/data";
import { subscribeDeribit } from "@/options/client/deribitWs";
import { deribitCurrency, normaliseDeribitTrade, type DeribitTrade } from "@/options/deribit";
import { C, fmtCompact, fmtDate, fmtExpiry, fmtIv, fmtPrice, fmtStrike, fmtTime, fmtUsd, VENUE_COLOR, VENUE_LABEL } from "@/options/format";
import { FLOW_VENUES, type FlowVenue, type OptionTrade, type OptionTradesResponse } from "@/options/types";
import { Plot } from "@/options/ui/Plot";
import { MiniSeg, OptionsToolbar, PanelState, Stat, StatRow, useOptionsPanel, type OptionsParams } from "@/options/ui/chrome";

export interface FlowParams extends OptionsParams {
  minPremium?: number;
  type?: "all" | "call" | "put";
  side?: "all" | "buy" | "sell";
  blocksOnly?: boolean;
}

const MIN_PREMIUMS = [0, 1_000, 10_000, 50_000, 250_000, 1_000_000];
const MAX_ROWS = 20_000;
const HOUR = 3600_000;
const BYBIT_POLL_MS = 10_000;

interface Feed {
  loading: boolean;
  live: boolean;
  error?: string;
  hasMore: boolean;
  recordedSince?: number | null;
}
const IDLE: Feed = { loading: true, live: false, hasMore: false };
const START: Record<FlowVenue, Feed> = { deribit: IDLE, bybit: IDLE };
const tradeKey = (t: OptionTrade) => `${t.venue}:${t.tradeId}`;

export default function FlowPanel(props: PanelProps<FlowParams>) {
  const panel = useOptionsPanel(props);
  const minPremium = props.params.minPremium ?? 10_000;
  // A new base or size filter is a new data set: remount rather than reset.
  return <Flow key={`${panel.base}:${minPremium}`} {...props} panel={panel} minPremium={minPremium} />;
}

function Flow({ params, updateParams, setTitle, panel, minPremium }: PanelProps<FlowParams> & { panel: ReturnType<typeof useOptionsPanel>; minPremium: number }) {
  const type = params.type ?? "all";
  const side = params.side ?? "all";
  const blocksOnly = !!params.blocksOnly;
  const [trades, setTrades] = useState<OptionTrade[]>([]);
  const [feeds, setFeeds] = useState(START);
  const [loadingOlder, setLoadingOlder] = useState(false);
  /** Per venue: everything after this time is loaded. */
  const scanned = useRef<Record<FlowVenue, number>>({ deribit: 0, bybit: 0 });
  const selected = FLOW_VENUES.filter((v) => !panel.venues || panel.venues.includes(v));
  const now = useNow(30_000);

  useEffect(() => setTitle(`${panel.base} Options Flow`), [panel.base, setTitle]);

  const merge = useCallback((list: OptionTrade[]) => {
    setTrades((cur) => {
      const m = new Map(cur.map((t) => [tradeKey(t), t]));
      for (const t of list) m.set(tradeKey(t), t);
      return [...m.values()].sort((a, b) => b.time - a.time).slice(0, MAX_ROWS);
    });
  }, []);

  const patch = useCallback((v: FlowVenue, p: Partial<Feed>) => setFeeds((f) => ({ ...f, [v]: { ...f[v], ...p } })), []);

  // Backfill the last 24h from each venue on its own, then stream Deribit and poll Bybit.
  useEffect(() => {
    let active = true;
    const alive = () => active;
    const end = Date.now();
    const since = end - 24 * HOUR;
    const retries = new Set<ReturnType<typeof setTimeout>>();
    const backfill = async (venue: FlowVenue, attempt = 0) => {
      scanned.current[venue] = end;
      try {
        const r = await fetchTrades(venue, { base: panel.base, end, since, limit: 3000, minPremium });
        if (!alive()) return;
        merge(r.data);
        scanned.current[venue] = r.scannedTo;
        patch(venue, { loading: false, error: undefined, hasMore: r.hasMore, recordedSince: r.recordedSince, ...(venue === "bybit" ? { live: r.source !== "cache" } : {}) });
      } catch (e) {
        if (!alive()) return;
        patch(venue, { loading: false, error: (e as Error).message });
        retries.add(setTimeout(() => void backfill(venue, attempt + 1), Math.min(60_000, 3000 * 2 ** attempt)));
      }
    };
    FLOW_VENUES.forEach((v) => void backfill(v));

    const off = subscribeDeribit(`trades.option.${deribitCurrency(panel.base)}.100ms`, (d) => {
      if (!alive()) return;
      patch("deribit", { live: true });
      const list = (d as DeribitTrade[])
        .map(normaliseDeribitTrade)
        .filter((t): t is OptionTrade => !!t && t.base === panel.base && t.premiumUsd >= minPremium);
      if (list.length) merge(list);
    });

    let timer: ReturnType<typeof setTimeout>;
    let polled = end;
    const poll = async () => {
      if (document.visibilityState !== "hidden") {
        const now = Date.now();
        try {
          // Overlap a minute: prints can arrive late.
          const r = await fetchTrades("bybit", { base: panel.base, end: now, since: polled - 60_000, limit: 3000, minPremium });
          if (!alive()) return;
          if (r.data.length) merge(r.data);
          const live = r.source !== "cache";
          if (live) polled = now;
          patch("bybit", { live, recordedSince: r.recordedSince });
        } catch {
          if (alive()) patch("bybit", { live: false });
        }
      }
      if (alive()) timer = setTimeout(poll, BYBIT_POLL_MS);
    };
    timer = setTimeout(poll, BYBIT_POLL_MS);
    return () => {
      active = false;
      retries.forEach(clearTimeout);
      clearTimeout(timer);
      off();
    };
  }, [panel.base, minPremium, merge, patch]);

  const olderVenues = selected.filter((v) => !feeds[v].loading && feeds[v].hasMore);
  const loadOlder = async () => {
    setLoadingOlder(true);
    // Read both venues back to the same time so hourly totals stay comparable.
    const target = Math.max(...olderVenues.map((v) => scanned.current[v])) - 24 * HOUR;
    await Promise.all(
      olderVenues.filter((v) => scanned.current[v] > target).map(async (venue) => {
        try {
          const r: OptionTradesResponse = await fetchTrades(venue, { base: panel.base, end: scanned.current[venue], since: target, limit: 3000, minPremium });
          merge(r.data);
          scanned.current[venue] = r.scannedTo;
          patch(venue, { error: undefined, hasMore: r.hasMore });
        } catch (e) {
          patch(venue, { error: (e as Error).message });
        }
      }),
    );
    setLoadingOlder(false);
  };

  const toggleVenue = (v: FlowVenue, solo: boolean) => {
    if (solo) return panel.setVenues([v]);
    const next = selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v];
    panel.setVenues(next.length === 0 || next.length === FLOW_VENUES.length ? undefined : next);
  };
  const venueNote = (v: FlowVenue) => {
    const f = feeds[v];
    const state = f.error ? `unavailable: ${f.error}` : f.loading ? "loading" : f.live ? "live" : v === "deribit" ? "waiting for the next print" : "showing saved prints, reconnecting";
    const since = v === "bybit" && f.recordedSince ? ` Recorded since ${fmtDate(f.recordedSince, true)}; earlier prints and gaps are not available.` : "";
    return `${VENUE_LABEL[v]}: ${state}.${since} Alt-click to show only this venue.`;
  };
  const loading = selected.some((v) => feeds[v].loading);
  const errors = selected.filter((v) => feeds[v].error).map((v) => `${VENUE_LABEL[v]}: ${feeds[v].error}`);
  const venueFilter = panel.venues;

  const shown = useMemo(
    () => trades.filter((t) => (!venueFilter || venueFilter.includes(t.venue)) && (type === "all" || t.optionType === type) && (side === "all" || t.side === side) && (!blocksOnly || t.block)),
    [trades, venueFilter, type, side, blocksOnly],
  );

  const stats = useMemo(() => {
    let callP = 0, putP = 0, buyP = 0, sellP = 0, blockP = 0;
    for (const t of shown) {
      if (t.optionType === "call") callP += t.premiumUsd;
      else putP += t.premiumUsd;
      if (t.side === "buy") buyP += t.premiumUsd;
      else sellP += t.premiumUsd;
      if (t.block) blockP += t.premiumUsd;
    }
    return { callP, putP, buyP, sellP, blockP, total: callP + putP };
  }, [shown]);

  // Hourly premium, calls vs puts.
  const hourly = useMemo(() => {
    const m = new Map<number, { c: number; p: number }>();
    for (const t of shown) {
      const h = Math.floor(t.time / HOUR) * HOUR;
      const r = m.get(h) ?? { c: 0, p: 0 };
      if (t.optionType === "call") r.c += t.premiumUsd;
      else r.p += t.premiumUsd;
      m.set(h, r);
    }
    return [...m.entries()].sort((a, b) => a[0] - b[0]);
  }, [shown]);

  return (
    <div className="flex h-full flex-col text-[12px]">
      <OptionsToolbar
        panel={panel}
        showVenues={false}
        right={
          <>
            <MiniSeg value={type} options={["all", "call", "put"] as const} onChange={(v) => updateParams({ type: v })} labels={{ all: "All", call: "Calls", put: "Puts" }} />
            <MiniSeg value={side} options={["all", "buy", "sell"] as const} onChange={(v) => updateParams({ side: v })} labels={{ all: "Both", buy: "Buys", sell: "Sells" }} />
            <button
              onClick={() => updateParams({ blocksOnly: !blocksOnly })}
              className={`h-6 rounded-md px-1.5 text-[11px] ${blocksOnly ? "bg-violet/20 text-violet" : "text-muted hover:bg-white/5"}`}
            >
              Blocks
            </button>
            <select
              value={minPremium}
              onChange={(e) => updateParams({ minPremium: Number(e.target.value) })}
              className="h-6 rounded-md bg-transparent px-1 text-[11px] text-muted outline-none hover:bg-white/5"
              title="Minimum premium (USD)"
            >
              {MIN_PREMIUMS.map((n) => (
                <option key={n} value={n} className="bg-raised">{n ? `≥ ${fmtUsd(n, 0)}` : "All sizes"}</option>
              ))}
            </select>
          </>
        }
      >
        <div className="flex shrink-0 items-center gap-0.5">
          {FLOW_VENUES.map((v) => {
            const on = selected.includes(v);
            const f = feeds[v];
            return (
              <button
                key={v}
                aria-pressed={on}
                title={venueNote(v)}
                onClick={(e) => toggleVenue(v, e.altKey || e.metaKey)}
                className={`flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] ${on ? "bg-white/6 text-text" : "text-faint hover:text-muted"}`}
              >
                <span className={`size-1.5 rounded-full ${f.error ? "bg-down" : f.live ? "bg-up" : "bg-amber"}`} />
                {VENUE_LABEL[v]}
              </button>
            );
          })}
        </div>
      </OptionsToolbar>
      <StatRow>
        <Stat label="Prints" value={fmtCompact(shown.length, 0)} />
        <Stat label="Premium" value={fmtUsd(stats.total)} />
        <Stat label="Calls" value={fmtUsd(stats.callP)} tone="up" />
        <Stat label="Puts" value={fmtUsd(stats.putP)} tone="down" />
        <Stat label="Bought / sold" value={`${fmtUsd(stats.buyP)} / ${fmtUsd(stats.sellP)}`} tone="muted" />
        <Stat label="Blocks" value={stats.total ? `${((stats.blockP / stats.total) * 100).toFixed(0)}%` : "–"} tone="muted" />
        <Stat label="Since" value={trades.length ? fmtDate(trades[trades.length - 1].time, true) : "–"} tone="muted" />
      </StatRow>
      <div className="h-[96px] shrink-0 border-b border-line p-1">
        <Plot
          xType="time"
          legend
          series={[
            { id: "c", label: "Call premium / h", type: "bar", color: C.up, data: hourly.map(([x, r]) => ({ x, y: r.c })) },
            { id: "p", label: "Put premium / h", type: "bar", color: C.down, data: hourly.map(([x, r]) => ({ x, y: -r.p })), format: (v) => fmtUsd(-v) },
          ]}
          yFormat={(v) => fmtUsd(Math.abs(v), 0)}
          xFormat={(v) => fmtDate(v, true)}
        />
      </div>
      <div className="min-h-0 flex-1">
        <PanelState loading={loading && !shown.length} error={errors.join(" · ") || undefined} empty={!shown.length && !olderVenues.length} emptyText="No prints match the filters yet">
          <div className="h-full overflow-auto">
            <table className="w-full border-collapse">
              <thead className="sticky top-0 z-10 bg-surface text-[10px] uppercase tracking-wide text-faint">
                <tr className="border-b border-line">
                  <th className="px-2 py-1 text-left font-medium">Time</th>
                  <th className="px-2 py-1 text-left font-medium">Venue</th>
                  <th className="px-2 py-1 text-left font-medium">Contract</th>
                  <th className="px-2 py-1 text-left font-medium">Side</th>
                  <th className="px-2 py-1 text-right font-medium">Size</th>
                  <th className="px-2 py-1 text-right font-medium">Price</th>
                  <th className="px-2 py-1 text-right font-medium">Premium</th>
                  <th className="px-2 py-1 text-right font-medium">IV</th>
                  <th className="px-2 py-1 text-right font-medium">Index</th>
                  <th className="px-2 py-1 text-left font-medium" />
                </tr>
              </thead>
              <tbody>
                {shown.slice(0, 1500).map((t) => {
                  const big = t.premiumUsd >= 1_000_000;
                  return (
                    <tr key={tradeKey(t)} className="h-[22px] border-b border-line/60 hover:bg-white/[0.03]">
                      <td className="num px-2 text-faint" title={new Date(t.time).toLocaleString()}>{now - t.time > 20 * HOUR ? fmtDate(t.time, true) : fmtTime(t.time)}</td>
                      <td className="whitespace-nowrap px-2 text-muted">
                        <span className="mr-1.5 inline-block size-1.5 rounded-full align-middle" style={{ background: VENUE_COLOR[t.venue] }} />
                        {VENUE_LABEL[t.venue]}
                      </td>
                      <td className="whitespace-nowrap px-2">
                        <span className="text-muted">{fmtExpiry(t.expiry)}</span> <span className="num font-medium">{fmtStrike(t.strike)}</span>{" "}
                        <span className={t.optionType === "call" ? "text-up" : "text-down"}>{t.optionType === "call" ? "C" : "P"}</span>
                      </td>
                      <td className={`px-2 font-medium ${t.side === "buy" ? "text-up" : "text-down"}`}>{t.side === "buy" ? "Buy" : "Sell"}</td>
                      <td className="num px-2 text-right">{fmtCompact(t.size)}</td>
                      <td className="num px-2 text-right text-muted">{fmtPrice(t.price)}</td>
                      <td className={`num px-2 text-right ${big ? "font-semibold text-terra" : ""}`}>{fmtUsd(t.premiumUsd)}</td>
                      <td className="num px-2 text-right text-muted">{fmtIv(t.iv)}</td>
                      <td className="num px-2 text-right text-faint">{fmtPrice(t.indexPrice)}</td>
                      <td className="px-2">{t.block && <span className="rounded bg-violet/15 px-1 text-[10px] font-medium text-violet">BLOCK</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!shown.length && <p className="px-4 pt-6 text-center text-xs text-faint">No prints match the filters in this window</p>}
            {olderVenues.length > 0 && (
              <div className="flex flex-col items-center gap-1 py-2">
                {errors.length > 0 && <span className="text-[11px] text-amber">{errors.join(" · ")}</span>}
                <button onClick={loadOlder} disabled={loadingOlder} className="flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1 text-[11px] text-muted hover:bg-white/5">
                  {loadingOlder && <Loader2 size={11} className="animate-spin" />} Load previous 24h
                </button>
              </div>
            )}
          </div>
        </PanelState>
      </div>
    </div>
  );
}
