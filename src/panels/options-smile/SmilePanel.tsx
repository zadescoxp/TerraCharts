"use client";

import { useEffect, useMemo } from "react";
import type { PanelProps } from "@/core/panels";
import { expiriesOf, forwardOf, groupByExpiry, smile, type SmilePoint } from "@/options/analytics";
import { useNow, useQuotes } from "@/options/client/data";
import { C, fmtDte, fmtExpiry, fmtIv, fmtPrice, fmtStrike, SERIES, VENUE_COLOR, VENUE_LABEL } from "@/options/format";
import { Plot, type PlotSeries } from "@/options/ui/Plot";
import { LiveBadge, MiniSeg, OptionsToolbar, PanelState, useOptionsPanel, type OptionsParams } from "@/options/ui/chrome";

export interface SmileParams extends OptionsParams {
  /** Overlaid expiries; empty = auto (≈7d, 30d, 90d). */
  expiries?: number[];
  x?: "strike" | "delta" | "moneyness";
  /** Compare venues for the first expiry instead of overlaying expiries. */
  compare?: boolean;
}

const deltaFmt = (v: number) => {
  if (Math.abs(v - 0.5) < 0.005) return "ATM";
  return v < 0.5 ? `${Math.round(v * 100)}ΔP` : `${Math.round((1 - v) * 100)}ΔC`;
};

function autoExpiries(expiries: number[], now: number) {
  const pick = (d: number) => expiries.reduce((b, e) => (Math.abs(e - now - d * 864e5) < Math.abs(b - now - d * 864e5) ? e : b), expiries[0]);
  return [...new Set([pick(7), pick(30), pick(90)])].filter((e) => e - now > 864e5 / 2).sort((a, b) => a - b);
}

export default function SmilePanel(props: PanelProps<SmileParams>) {
  const { params, updateParams, setTitle } = props;
  const panel = useOptionsPanel(props);
  const { quotes, data, loading, error, updated, refresh, spot } = useQuotes(panel.base, panel.venues);
  const now = useNow(60_000);
  const all = useMemo(() => expiriesOf(quotes).filter((e) => e - now > 3 * 3600_000), [quotes, now]);
  const chosen = useMemo(() => {
    const keep = (params.expiries ?? []).filter((e) => all.includes(e));
    return keep.length ? keep : autoExpiries(all, now);
  }, [params.expiries, all, now]);
  const xMode = params.x ?? "strike";
  const compare = !!params.compare;

  useEffect(() => setTitle(`${panel.base} Vol Smile`), [panel.base, setTitle]);

  const toX = (p: SmilePoint) => (xMode === "strike" ? p.strike : xMode === "moneyness" ? p.logMoney * 100 : 1 - p.callDelta);
  const keepPt = (p: SmilePoint) => xMode !== "delta" || (p.callDelta > 0.03 && p.callDelta < 0.97);

  const series = useMemo<PlotSeries[]>(() => {
    const byExp = new Map(groupByExpiry(quotes));
    if (compare) {
      const e = chosen[0];
      const qs = byExp.get(e) ?? [];
      const F = forwardOf(qs);
      const venues = [...new Set(qs.map((q) => q.venue))];
      return venues.map((v) => ({
        id: v,
        label: `${VENUE_LABEL[v]} ${fmtExpiry(e)}`,
        color: VENUE_COLOR[v],
        data: smile(qs.filter((q) => q.venue === v), F).filter(keepPt).map((p) => ({ x: toX(p), y: p.iv })),
      }));
    }
    return chosen.map((e, i) => {
      const qs = byExp.get(e) ?? [];
      return {
        id: String(e),
        label: `${fmtExpiry(e)} · ${fmtDte(e)}`,
        color: SERIES[i % SERIES.length],
        data: smile(qs).filter(keepPt).map((p) => ({ x: toX(p), y: p.iv })),
      };
    });
  }, [quotes, chosen, compare, xMode]); // eslint-disable-line react-hooks/exhaustive-deps

  const nearF = useMemo(() => forwardOf(quotes.filter((q) => q.expiry === chosen[0])), [quotes, chosen]);
  const vLine = xMode === "strike" ? [{ value: nearF, color: C.terra, label: `F ${fmtPrice(nearF)}` }] : xMode === "moneyness" ? [{ value: 0, color: C.terra, label: "ATM" }] : [{ value: 0.5, color: C.terra, label: "ATM" }];

  // Default view: ±35% around spot for strikes (wings are noisy and long).
  const xDomain: [number, number] | undefined =
    xMode === "strike" && Number.isFinite(spot) ? [spot * 0.6, spot * 1.5] : xMode === "moneyness" ? [-50, 40] : undefined;

  const toggle = (e: number) => {
    const set = new Set(chosen);
    if (set.has(e)) set.delete(e);
    else set.add(e);
    updateParams({ expiries: [...set].sort((a, b) => a - b) });
  };

  return (
    <div className="flex h-full flex-col">
      <OptionsToolbar
        panel={panel}
        right={
          <>
            <MiniSeg value={xMode} options={["strike", "delta", "moneyness"] as const} onChange={(x) => updateParams({ x })} labels={{ strike: "Strike", delta: "Delta", moneyness: "ln(K/F)" }} />
            <MiniSeg value={compare ? "venues" : "expiries"} options={["expiries", "venues"] as const} onChange={(v) => updateParams({ compare: v === "venues" })} labels={{ expiries: "Overlay", venues: "By venue" }} />
            <LiveBadge updated={updated} loading={loading} error={error} onRefresh={refresh} />
          </>
        }
      />
      <div className="flex shrink-0 items-center gap-0.5 overflow-x-auto border-b border-line px-1.5 py-1">
        {all.map((e) => {
          const i = chosen.indexOf(e);
          const on = i >= 0;
          return (
            <button
              key={e}
              onClick={() => (compare ? updateParams({ expiries: [e] }) : toggle(e))}
              className={`flex h-6 shrink-0 items-center gap-1 rounded-md px-2 text-[11px] ${on ? "bg-white/8 text-text" : "text-faint hover:text-muted"}`}
            >
              {on && <span className="size-1.5 rounded-full" style={{ background: compare ? C.terra : SERIES[i % SERIES.length] }} />}
              {fmtExpiry(e)}
            </button>
          );
        })}
      </div>
      <div className="min-h-0 flex-1 p-1">
        <PanelState loading={loading && !data} error={error} empty={!series.some((s) => s.data.length)} emptyText="No smile for the selected expiries/venues">
          <Plot
            series={series}
            xDomain={xDomain}
            resetKey={`${panel.base}-${xMode}`}
            vLines={vLine}
            yFormat={(v) => fmtIv(v, 0)}
            xFormat={xMode === "strike" ? fmtStrike : xMode === "moneyness" ? (v) => `${v.toFixed(0)}%` : deltaFmt}
            tooltipExtra={xMode === "strike" && nearF ? (x) => `${((x / nearF - 1) * 100).toFixed(1)}% from F` : undefined}
          />
        </PanelState>
      </div>
    </div>
  );
}
