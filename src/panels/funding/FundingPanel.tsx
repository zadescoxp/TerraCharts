"use client";

import { useEffect, useMemo, useState } from "react";
import type { PanelProps } from "@/core/panels";
import type { Instrument, MarketTicker, SeriesPoint, Venue } from "@/core/types";
import { useWorkspace, type LinkChannel } from "@/core/workspace";
import { useTickers, useTickerSnapshot } from "@/data/live/tickers";
import { AssetLogo, VENUE_LABEL, VenueLogo } from "@/data/logos";
import { ChannelDot, Toolbar } from "../common/PanelToolbar";
import { BasePicker, Chip, SeriesChart, VENUE_COLOR, fmtPct, fundingNorm, useNow, type Backfill, type ChartSeries } from "../market-watch/shared";

const VENUES: Venue[] = ["binance", "bybit", "okx", "hyperliquid", "bitget", "gate", "deribit"];
const DAYS = [7, 30, 90] as const;

export interface FundingParams {
  channel?: LinkChannel;
  base?: string;
  mode?: "8h" | "apr";
  days?: (typeof DAYS)[number];
  rows?: number;
}

/** For each underlying: the perp with the largest OI on each venue (one funding rate per venue). */
function perpGrid(all: Instrument[], ticks: Record<string, MarketTicker>) {
  const grid = new Map<string, Map<Venue, Instrument>>();
  const oi = (i: Instrument) => ticks[i.id]?.openInterest ?? ticks[i.id]?.volume24h ?? 0;
  for (const i of all) {
    if (i.kind !== "perp") continue;
    let row = grid.get(i.base);
    if (!row) grid.set(i.base, (row = new Map()));
    const cur = row.get(i.venue);
    if (!cur || oi(i) > oi(cur)) row.set(i.venue, i);
  }
  return grid;
}

function cellBg(v: number | undefined, mode: "8h" | "apr") {
  if (v === undefined) return undefined;
  const scale = mode === "8h" ? 0.0005 : 0.5; // 0.05%/8h ≈ 55% APR saturates
  const a = Math.min(1, Math.abs(v) / scale) * 0.32 + 0.04;
  return v >= 0 ? `rgb(34 197 139 / ${a})` : `rgb(244 71 95 / ${a})`;
}

export default function FundingPanel({ params, updateParams }: PanelProps<FundingParams>) {
  const channel = params.channel ?? "terra";
  const mode = params.mode ?? "apr";
  const days = params.days ?? 30;
  const nRows = params.rows ?? 30;

  useTickerSnapshot();
  const instruments = useWorkspace((s) => s.instruments);
  const setChannel = useWorkspace((s) => s.setChannelInstrument);
  const channelInst = useWorkspace((s) => s.instruments[s.channels[channel]]);
  const base = params.base ?? channelInst?.base ?? "BTC";
  const snapshotAt = useTickers((s) => s.snapshotAt);
  const ticks = useTickers((s) => s.byId);

  const all = useMemo(() => Object.values(instruments), [instruments]);
  const grid = useMemo(() => perpGrid(all, useTickers.getState().byId), [all, snapshotAt]); // eslint-disable-line react-hooks/exhaustive-deps

  // Rows: the selected base first, then the largest underlyings by total OI.
  const bases = useMemo(() => {
    const total = (b: string) => [...(grid.get(b)?.values() ?? [])].reduce((s, i) => s + (ticks[i.id]?.openInterest ?? 0), 0);
    const ranked = [...grid.keys()].filter((b) => (grid.get(b)?.size ?? 0) >= 2).sort((a, b) => total(b) - total(a)).slice(0, nRows);
    return [base, ...ranked.filter((b) => b !== base)];
  }, [grid, base, nRows, snapshotAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const legs = useMemo(() => [...(grid.get(base)?.values() ?? [])], [grid, base]);
  const legKey = legs.map((l) => l.id).sort().join(",");

  // Funding history per venue for the selected underlying (backfilled, then the live predicted rate appended).
  const [histState, setHist] = useState<{ key: string; data: Record<string, SeriesPoint[]> }>({ key: "", data: {} });
  const reqKey = `${legKey}|${days}`;
  const loading = !!legKey && histState.key !== reqKey;
  const hist = histState.data;
  useEffect(() => {
    if (!legKey) return;
    let alive = true;
    const t = useTickers.getState().byId;
    Promise.all(
      legKey.split(",").map(async (id) => {
        const h = t[id]?.fundingIntervalH ?? (id.startsWith("hyperliquid") ? 1 : 8);
        const limit = Math.min(2000, Math.ceil((days * 24) / (id.startsWith("deribit") ? 1 : h)));
        try {
          const r = await fetch(`/api/markets/funding?instrument=${encodeURIComponent(id)}&limit=${limit}`);
          const j = (await r.json()) as Backfill;
          return [id, r.ok ? j.data : []] as const;
        } catch {
          return [id, []] as const;
        }
      }),
    ).then((rows) => {
      if (!alive) return;
      setHist({ key: `${legKey}|${days}`, data: Object.fromEntries(rows) });
    });
    return () => {
      alive = false;
    };
  }, [legKey, days]);

  const now = useNow();
  const series: ChartSeries[] = useMemo(() => {
    const cutoff = now - days * 86_400_000;
    return legs
      .map((i) => {
        const t = ticks[i.id];
        // Deribit history is already an 8h-equivalent rate, sampled hourly.
        const interval = i.venue === "deribit" ? 8 : (t?.fundingIntervalH ?? (i.venue === "hyperliquid" ? 1 : 8));
        const pts = (hist[i.id] ?? [])
          .filter((p) => p.time >= cutoff)
          .map((p) => ({ time: p.time, value: fundingNorm(p.value, interval, mode)! }));
        const live = fundingNorm(t?.funding, i.venue === "deribit" ? 8 : t?.fundingIntervalH, mode);
        if (pts.length && live !== undefined) pts.push({ time: Math.max(now, pts[pts.length - 1].time + 1), value: live });
        return { id: i.id, label: VENUE_LABEL[i.venue], color: VENUE_COLOR[i.venue], data: pts };
      })
      .filter((s) => s.data.length);
  }, [legs, hist, ticks, mode, days, now]);

  const fmt = (v: number) => fmtPct(v, mode === "8h" ? 4 : 1, false);

  return (
    <div className="flex h-full flex-col text-[12.5px]">
      <Toolbar>
        <ChannelDot channel={channel} onChange={(c) => updateParams({ channel: c })} />
        <BasePicker value={base} onChange={(b) => updateParams({ base: b })} />
        <div className="mx-1 h-4 w-px bg-line" />
        <Chip on={mode === "8h"} onClick={() => updateParams({ mode: "8h" })}>8h rate</Chip>
        <Chip on={mode === "apr"} onClick={() => updateParams({ mode: "apr" })}>APR</Chip>
        <div className="mx-1 h-4 w-px bg-line" />
        {DAYS.map((d) => (
          <Chip key={d} on={days === d} onClick={() => updateParams({ days: d })}>{d}d</Chip>
        ))}
      </Toolbar>

      {/* History chart for the selected underlying */}
      <div className="flex h-[42%] min-h-[150px] shrink-0 flex-col border-b border-line">
        <div className="flex items-center gap-3 px-2 pt-1.5 text-[11px]">
          <span className="font-semibold text-text">{base} funding</span>
          {series.map((s) => (
            <span key={s.id} className="flex items-center gap-1 text-muted">
              <span className="size-1.5 rounded-full" style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
          {loading && <span className="text-faint">loading…</span>}
        </div>
        <div className="min-h-0 flex-1 px-1">
          <SeriesChart series={series} format={fmt} emptyText={loading ? "Backfilling funding history…" : "No funding history"} />
        </div>
      </div>

      {/* Cross-venue matrix */}
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full border-collapse text-[12px]">
          <thead className="sticky top-0 z-10 bg-surface">
            <tr className="text-[11px] text-faint">
              <th className="px-2 py-1 text-left font-normal">Underlying</th>
              {VENUES.map((v) => (
                <th key={v} className="px-1.5 py-1 text-right font-normal">
                  <span className="inline-flex items-center gap-1"><VenueLogo venue={v} size={11} />{VENUE_LABEL[v]}</span>
                </th>
              ))}
              <th className="px-2 py-1 text-right font-normal">Spread</th>
            </tr>
          </thead>
          <tbody>
            {bases.map((b) => {
              const row = grid.get(b);
              const vals = VENUES.map((v) => {
                const i = row?.get(v);
                const t = i && ticks[i.id];
                return { v, i, val: t ? fundingNorm(t.funding, v === "deribit" ? 8 : t.fundingIntervalH, mode) : undefined };
              });
              const known = vals.map((x) => x.val).filter((x): x is number => x !== undefined);
              const spread = known.length >= 2 ? Math.max(...known) - Math.min(...known) : undefined;
              const any = [...(row?.values() ?? [])][0];
              return (
                <tr key={b} className={`border-t border-line/60 ${b === base ? "bg-white/[0.04]" : "hover:bg-white/[0.02]"}`}>
                  <td className="cursor-pointer px-2 py-1" onClick={() => updateParams({ base: b })}>
                    <span className="flex items-center gap-1.5 font-medium">
                      {any && <AssetLogo inst={any} size={15} />}
                      {b}
                    </span>
                  </td>
                  {vals.map(({ v, i, val }) => (
                    <td
                      key={v}
                      onClick={() => {
                        if (!i) return;
                        updateParams({ base: b });
                        setChannel(channel, i.id);
                      }}
                      title={i ? `${i.venueSymbol} — click to load` : undefined}
                      className={`num px-1.5 py-1 text-right ${i ? "cursor-pointer" : ""}`}
                      style={{ background: cellBg(val, mode) }}
                    >
                      {val === undefined ? <span className="text-faint">{i ? "…" : ""}</span> : fmt(val)}
                    </td>
                  ))}
                  <td className="num px-2 py-1 text-right text-muted">{spread === undefined ? "" : fmt(spread)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="px-2 py-2 text-[10.5px] text-faint">
          Rates normalised to {mode === "8h" ? "an 8-hour period" : "a simple annual rate"} from each venue&apos;s funding interval (Hyperliquid hourly). Largest-OI perp per venue.
        </div>
      </div>
    </div>
  );
}
