"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import type { PanelProps } from "@/core/panels";
import { fetchHistory, useNow } from "@/options/client/data";
import { subscribeDeribit } from "@/options/client/deribitWs";
import { deribitCurrency, normaliseDeribitTrade, type DeribitTrade } from "@/options/deribit";
import { C, fmtCompact, fmtDate, fmtExpiry, fmtIv, fmtPrice, fmtStrike, fmtTime, fmtUsd } from "@/options/format";
import type { OptionTrade } from "@/options/types";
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

export default function FlowPanel(props: PanelProps<FlowParams>) {
  const { params, updateParams, setTitle } = props;
  const panel = useOptionsPanel(props);
  const minPremium = params.minPremium ?? 10_000;
  const type = params.type ?? "all";
  const side = params.side ?? "all";
  const blocksOnly = !!params.blocksOnly;
  const [trades, setTrades] = useState<OptionTrade[]>([]);
  const [state, setState] = useState<{ loading: boolean; error?: string; older: boolean; loadingOlder: boolean }>({ loading: true, older: false, loadingOlder: false });
  const [live, setLive] = useState(false);
  const oldest = useRef<number>(0);
  const now = useNow(30_000);

  useEffect(() => setTitle(`${panel.base} Options Flow`), [panel.base, setTitle]);

  const merge = useCallback((list: OptionTrade[]) => {
    setTrades((cur) => {
      const m = new Map(cur.map((t) => [t.tradeId, t]));
      for (const t of list) m.set(t.tradeId, t);
      return [...m.values()].sort((a, b) => b.time - a.time).slice(0, MAX_ROWS);
    });
  }, []);

  // Backfill the last 24h, then stream live prints.
  useEffect(() => {
    let alive = true;
    setTrades([]);
    setState({ loading: true, older: false, loadingOlder: false });
    const end = Date.now();
    oldest.current = end - 24 * HOUR;
    fetchHistory<OptionTrade>({ kind: "trades", base: panel.base, end, since: end - 24 * HOUR, limit: 3000, minPremium })
      .then((r) => {
        if (!alive) return;
        merge(r.data);
        if (r.data.length) oldest.current = Math.min(oldest.current, r.data[0].time);
        setState({ loading: false, older: true, loadingOlder: false });
      })
      .catch((e) => alive && setState({ loading: false, error: (e as Error).message, older: false, loadingOlder: false }));
    const off = subscribeDeribit(`trades.option.${deribitCurrency(panel.base)}.100ms`, (d) => {
      if (!alive) return;
      setLive(true);
      const list = (d as DeribitTrade[])
        .map(normaliseDeribitTrade)
        .filter((t): t is OptionTrade => !!t && t.base === panel.base && t.premiumUsd >= minPremium);
      if (list.length) merge(list);
    });
    return () => {
      alive = false;
      off();
      setLive(false);
    };
  }, [panel.base, minPremium, merge]);

  const loadOlder = async () => {
    setState((s) => ({ ...s, loadingOlder: true }));
    const end = oldest.current - 1;
    try {
      const r = await fetchHistory<OptionTrade>({ kind: "trades", base: panel.base, end, since: end - 24 * HOUR, limit: 3000, minPremium });
      merge(r.data);
      oldest.current = r.data.length ? r.data[0].time : end - 24 * HOUR;
      setState((s) => ({ ...s, loadingOlder: false, older: true }));
    } catch (e) {
      setState((s) => ({ ...s, loadingOlder: false, error: (e as Error).message }));
    }
  };

  const shown = useMemo(
    () => trades.filter((t) => (type === "all" || t.optionType === type) && (side === "all" || t.side === side) && (!blocksOnly || t.block)),
    [trades, type, side, blocksOnly],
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
            <span className="flex items-center gap-1 px-1 text-[11px] text-faint" title="Deribit option prints, live via WebSocket">
              <span className={`size-1.5 rounded-full ${live ? "bg-up" : "bg-amber"}`} /> Deribit
            </span>
          </>
        }
      />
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
        <PanelState loading={state.loading && !trades.length} error={state.error} empty={!shown.length} emptyText="No prints match the filters yet">
          <div className="h-full overflow-auto">
            <table className="w-full border-collapse">
              <thead className="sticky top-0 z-10 bg-surface text-[10px] uppercase tracking-wide text-faint">
                <tr className="border-b border-line">
                  <th className="px-2 py-1 text-left font-medium">Time</th>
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
                    <tr key={t.tradeId} className="h-[22px] border-b border-line/60 hover:bg-white/[0.03]">
                      <td className="num px-2 text-faint" title={new Date(t.time).toLocaleString()}>{now - t.time > 20 * HOUR ? fmtDate(t.time, true) : fmtTime(t.time)}</td>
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
            {state.older && (
              <div className="flex justify-center py-2">
                <button onClick={loadOlder} disabled={state.loadingOlder} className="flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1 text-[11px] text-muted hover:bg-white/5">
                  {state.loadingOlder && <Loader2 size={11} className="animate-spin" />} Load previous 24h
                </button>
              </div>
            )}
          </div>
        </PanelState>
      </div>
    </div>
  );
}
