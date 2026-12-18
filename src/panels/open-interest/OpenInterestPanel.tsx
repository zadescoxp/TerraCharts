"use client";

import type { PanelProps } from "@/core/panels";
import type { Resolution, SeriesPoint, Venue } from "@/core/types";
import { useWorkspace, type LinkChannel } from "@/core/workspace";
import { useTickers, useTickerSnapshot } from "@/data/live/tickers";
import { VENUE_LABEL, VenueLogo } from "@/data/logos";
import { ChannelDot, Toolbar } from "../common/PanelToolbar";
import { BasePicker, Chip, SeriesChart, VENUE_COLOR, dirClass, fmtPct, fmtUsd, useJson, useNow, type Backfill, type ChartSeries } from "../market-watch/shared";

export interface OpenInterestParams {
  channel?: LinkChannel;
  base?: string;
  res?: Resolution;
  stacked?: boolean;
}

const RES: Resolution[] = ["5m", "15m", "1h", "4h", "1d"];
const LIMIT: Partial<Record<Resolution, number>> = { "5m": 288, "15m": 384, "1h": 500, "4h": 180, "1d": 30 };

type AggResponse = Backfill & { legs: Record<string, SeriesPoint[]>; current: Record<string, number>; partial: string[] };

export default function OpenInterestPanel({ params, updateParams }: PanelProps<OpenInterestParams>) {
  const channel = params.channel ?? "terra";
  const channelInst = useWorkspace((s) => s.instruments[s.channels[channel]]);
  const base = params.base ?? channelInst?.base ?? "BTC";
  const res = params.res ?? "1h";
  const stacked = params.stacked ?? false;

  useTickerSnapshot();
  const ticks = useTickers((s) => s.byId);
  const agg = useJson<AggResponse>(`/api/markets/oi/aggregate?base=${encodeURIComponent(base)}&res=${res}&limit=${LIMIT[res]}`, 5 * 60_000);

  const legIds = Object.keys(agg.data?.legs ?? {});
  const allIds = Object.keys(agg.data?.current ?? {});
  const now = useNow();

  // Live: the latest snapshot OI per venue replaces the open bucket of each leg and of the total.
  const liveOf = (id: string) => ticks[id]?.openInterest ?? agg.data?.current[id];
  const liveTotalHist = legIds.reduce((s, id) => s + (liveOf(id) ?? 0), 0);
  const liveTotalAll = allIds.reduce((s, id) => s + (liveOf(id) ?? 0), 0);

  const series: ChartSeries[] = (() => {
    const d = agg.data;
    if (!d) return [];
    const withLive = (pts: SeriesPoint[], v: number | undefined) =>
      v && pts.length ? [...pts, { time: Math.max(now, pts[pts.length - 1].time + 1), value: v }] : pts;
    if (!stacked) return [{ id: "total", label: "Total (history venues)", color: "var(--color-terra)", data: withLive(d.data, liveTotalHist || undefined), area: true }];
    return legIds.map((id) => {
      const v = id.split(":")[0] as Venue;
      return { id, label: VENUE_LABEL[v], color: VENUE_COLOR[v], data: withLive(d.legs[id], liveOf(id)) };
    });
  })();

  const first = agg.data?.data[0]?.value;
  const change = first && liveTotalHist ? liveTotalHist / first - 1 : undefined;

  const breakdown = allIds
    .map((id) => ({ id, venue: id.split(":")[0] as Venue, v: liveOf(id) ?? 0, partial: agg.data?.partial.includes(id) }))
    .sort((a, b) => b.v - a.v);
  const maxV = Math.max(1, ...breakdown.map((b) => b.v));

  return (
    <div className="flex h-full flex-col text-[12.5px]">
      <Toolbar>
        <ChannelDot channel={channel} onChange={(c) => updateParams({ channel: c })} />
        <BasePicker value={base} onChange={(b) => updateParams({ base: b })} />
        <div className="mx-1 h-4 w-px bg-line" />
        {RES.map((r) => (
          <Chip key={r} on={res === r} onClick={() => updateParams({ res: r })}>{r}</Chip>
        ))}
        <div className="mx-1 h-4 w-px bg-line" />
        <Chip on={!stacked} onClick={() => updateParams({ stacked: false })}>Total</Chip>
        <Chip on={stacked} onClick={() => updateParams({ stacked: true })}>By venue</Chip>
      </Toolbar>

      <div className="flex items-baseline gap-3 px-3 pt-2">
        <span className="text-[11px] text-faint">{base} perp open interest · all venues</span>
        <span className="num text-lg font-semibold">{fmtUsd(liveTotalAll)}</span>
        {change !== undefined && (
          <span className={`num text-[12px] ${dirClass(change)}`}>{fmtPct(change)} over window</span>
        )}
        {agg.loading && <span className="text-[11px] text-faint">backfilling…</span>}
      </div>

      <div className="min-h-[160px] flex-1 px-1">
        <SeriesChart series={series} format={(v) => fmtUsd(v)} emptyText={agg.error ?? (agg.loading ? "Backfilling open interest…" : "No OI history")} />
      </div>

      <div className="shrink-0 border-t border-line px-3 py-2">
        <div className="mb-1 text-[11px] text-faint">By venue (largest perp per venue)</div>
        <div className="grid gap-1">
          {breakdown.map((b) => (
            <div key={b.id} className="grid grid-cols-[110px_1fr_70px_44px] items-center gap-2 text-[12px]">
              <span className="flex items-center gap-1.5 truncate">
                <VenueLogo venue={b.venue} size={12} />
                {VENUE_LABEL[b.venue]}
                {b.partial && <span title="No venue OI history: collecting our own snapshots" className="text-[10px] text-faint">·live</span>}
              </span>
              <span className="h-1.5 rounded-full bg-white/5">
                <span className="block h-1.5 rounded-full" style={{ width: `${(b.v / maxV) * 100}%`, background: VENUE_COLOR[b.venue] }} />
              </span>
              <span className="num text-right">{fmtUsd(b.v)}</span>
              <span className="num text-right text-muted">{liveTotalAll ? `${((b.v / liveTotalAll) * 100).toFixed(0)}%` : ""}</span>
            </div>
          ))}
        </div>
        {!!agg.data?.partial.length && (
          <div className="mt-1.5 text-[10.5px] text-faint">
            History covers {legIds.map((id) => VENUE_LABEL[id.split(":")[0] as Venue]).join(", ")}; venues marked ·live have no public OI history and fill in from TerraCharts snapshots.
          </div>
        )}
      </div>
    </div>
  );
}
