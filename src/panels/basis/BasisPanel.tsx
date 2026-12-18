"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { PanelProps } from "@/core/panels";
import type { Resolution, Venue } from "@/core/types";
import { useWorkspace, type LinkChannel } from "@/core/workspace";
import { VENUE_LABEL, VenueLogo } from "@/data/logos";
import { ChannelDot, Toolbar } from "../common/PanelToolbar";
import { BasePicker, Chip, SeriesChart, VENUE_COLOR, dirClass, fmtPct, fmtPrice, fmtUsd, useJson, useNow, type Backfill } from "../market-watch/shared";

interface TermPoint {
  instrumentId: string;
  venue: Venue;
  label: string;
  linear: boolean;
  expiry: number;
  days: number;
  price: number;
  reference: number;
  basis: number;
  annualised: number;
  openInterest?: number;
  volume24h?: number;
}

export interface BasisParams {
  channel?: LinkChannel;
  base?: string;
  selected?: string;
  res?: Resolution;
}

const RES: Resolution[] = ["1h", "4h", "1d"];
const LIMIT: Partial<Record<Resolution, number>> = { "1h": 720, "4h": 540, "1d": 365 };

/** Term structure: annualised basis vs days to expiry, one line per venue. */
function TermCurve({ points, selected, onSelect }: { points: TermPoint[]; selected?: string; onSelect: (id: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(400);
  const [h, setH] = useState(180);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      setW(e.contentRect.width);
      setH(e.contentRect.height);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  if (!points.length) return <div ref={ref} className="flex h-full items-center justify-center text-xs text-faint">No dated futures for this underlying</div>;
  const L = 8, R = 52, T = 10, B = 20;
  const maxD = Math.max(...points.map((p) => p.days)) * 1.05;
  let y0 = Math.min(0, ...points.map((p) => p.annualised));
  let y1 = Math.max(0, ...points.map((p) => p.annualised));
  const pad = (y1 - y0) * 0.12 || 0.01;
  y0 -= pad;
  y1 += pad;
  const sx = (d: number) => L + (Math.sqrt(d) / Math.sqrt(maxD)) * (w - L - R); // sqrt time axis spreads the front end
  const sy = (v: number) => T + (1 - (v - y0) / (y1 - y0)) * (h - T - B);
  // One curve per venue and margin type (inverse and linear books price differently).
  const byVenue = new Map<string, TermPoint[]>();
  for (const p of points) {
    const k = `${p.venue}${p.linear ? "" : ":inv"}`;
    byVenue.set(k, [...(byVenue.get(k) ?? []), p]);
  }
  const dayTicks = [7, 30, 90, 180, 365].filter((d) => d < maxD);
  return (
    <div ref={ref} className="h-full w-full">
      <svg width={w} height={h} className="block">
        {Array.from({ length: 5 }, (_, i) => y0 + ((y1 - y0) * i) / 4).map((v, i) => (
          <g key={i}>
            <line x1={L} x2={w - R} y1={sy(v)} y2={sy(v)} stroke="var(--color-line)" />
            <text x={w - R + 6} y={sy(v) + 3.5} fontSize={10} fill="var(--color-faint)">{fmtPct(v, 1, false)}</text>
          </g>
        ))}
        <line x1={L} x2={w - R} y1={sy(0)} y2={sy(0)} stroke="var(--color-line-strong)" />
        {dayTicks.map((d) => (
          <text key={d} x={sx(d)} y={h - 5} fontSize={10} fill="var(--color-faint)" textAnchor="middle">{d < 365 ? `${d}d` : "1y"}</text>
        ))}
        {[...byVenue].map(([k, pts]) => {
          const v = pts[0].venue;
          return (
          <g key={k}>
            <polyline points={pts.map((p) => `${sx(p.days)},${sy(p.annualised)}`).join(" ")} fill="none" stroke={VENUE_COLOR[v]} strokeWidth={1.3} opacity={0.8} strokeDasharray={k.endsWith(":inv") ? "4 3" : undefined} />
            {pts.map((p) => (
              <circle key={p.instrumentId} cx={sx(p.days)} cy={sy(p.annualised)} r={p.instrumentId === selected ? 4.5 : 3} fill={VENUE_COLOR[v]}
                stroke={p.instrumentId === selected ? "white" : "none"} className="cursor-pointer" onClick={() => onSelect(p.instrumentId)}>
                <title>{`${VENUE_LABEL[v]} ${p.label}: ${fmtPct(p.annualised, 2)} ann. (${p.days.toFixed(0)}d)`}</title>
              </circle>
            ))}
          </g>
          );
        })}
      </svg>
    </div>
  );
}

export default function BasisPanel({ params, updateParams }: PanelProps<BasisParams>) {
  const channel = params.channel ?? "terra";
  const channelInst = useWorkspace((s) => s.instruments[s.channels[channel]]);
  const setChannel = useWorkspace((s) => s.setChannelInstrument);
  const base = params.base ?? (channelInst?.assetClass === "crypto" ? channelInst.base : "BTC");
  const res = params.res ?? "1h";

  const term = useJson<{ points: TermPoint[] }>(`/api/markets/term?base=${encodeURIComponent(base)}`, 10_000);
  const all = useMemo(() => term.data?.points ?? [], [term.data]);
  // The curve skips near-empty books (they print noise); the table lists everything.
  const points = useMemo(() => all.filter((p) => (p.openInterest ?? 0) >= 50_000 || p.openInterest === undefined), [all]);
  const liquid = [...points].filter((p) => p.days > 20).sort((a, b) => (b.openInterest ?? 0) - (a.openInterest ?? 0))[0];
  const selected = params.selected && all.some((p) => p.instrumentId === params.selected) ? params.selected : (liquid ?? points[0])?.instrumentId;
  const sel = all.find((p) => p.instrumentId === selected);

  const hist = useJson<Backfill & { reference?: string }>(
    selected ? `/api/markets/basis?instrument=${encodeURIComponent(selected)}&res=${res}&limit=${LIMIT[res]}` : null,
    5 * 60_000,
  );
  const now = useNow();
  const series = useMemo(() => {
    const d = [...(hist.data?.data ?? [])];
    if (sel && d.length) d.push({ time: Math.max(now, d[d.length - 1].time + 1), value: sel.annualised });
    return sel ? [{ id: sel.instrumentId, label: `${VENUE_LABEL[sel.venue]} ${sel.label}`, color: VENUE_COLOR[sel.venue], data: d, area: true }] : [];
  }, [hist.data, sel, now]);

  return (
    <div className="flex h-full flex-col text-[12.5px]">
      <Toolbar>
        <ChannelDot channel={channel} onChange={(c) => updateParams({ channel: c })} />
        <BasePicker value={base} onChange={(b) => updateParams({ base: b, selected: undefined })} quick={["BTC", "ETH", "SOL", "XRP", "AVAX"]} />
        <span className="ml-auto pr-1 text-[11px] text-faint">Annualised basis vs index / perp</span>
      </Toolbar>

      <div className="grid min-h-0 flex-1 grid-rows-[minmax(140px,1fr)_minmax(140px,1fr)_auto]">
        <div className="flex min-h-0 flex-col border-b border-line">
          <div className="flex items-center gap-3 px-2 pt-1.5 text-[11px]">
            <span className="font-semibold">{base} term structure</span>
            {[...new Set(points.map((p) => p.venue))].map((v) => (
              <span key={v} className="flex items-center gap-1 text-muted">
                <span className="size-1.5 rounded-full" style={{ background: VENUE_COLOR[v] }} />
                {VENUE_LABEL[v]}
              </span>
            ))}
            {term.loading && !points.length && <span className="text-faint">loading…</span>}
          </div>
          <div className="min-h-0 flex-1 px-1">
            <TermCurve points={points} selected={selected} onSelect={(id) => updateParams({ selected: id })} />
          </div>
        </div>

        <div className="flex min-h-0 flex-col border-b border-line">
          <div className="flex items-center gap-2 px-2 pt-1.5 text-[11px]">
            <span className="font-semibold">{sel ? `${VENUE_LABEL[sel.venue]} ${sel.label}` : "—"} basis history</span>
            <div className="ml-auto flex">
              {RES.map((r) => (
                <Chip key={r} on={res === r} onClick={() => updateParams({ res: r })}>{r}</Chip>
              ))}
            </div>
          </div>
          <div className="min-h-0 flex-1 px-1">
            <SeriesChart series={series} format={(v) => fmtPct(v, 1, false)} emptyText={hist.loading ? "Backfilling basis…" : hist.error ?? "No basis history"} />
          </div>
        </div>

        <div className="max-h-[38vh] overflow-auto">
          <table className="w-full text-[12px]">
            <thead className="sticky top-0 bg-surface text-[11px] text-faint">
              <tr>
                <th className="px-2 py-1 text-left font-normal">Contract</th>
                <th className="px-1.5 py-1 text-right font-normal">Days</th>
                <th className="px-1.5 py-1 text-right font-normal">Price</th>
                <th className="px-1.5 py-1 text-right font-normal">Basis</th>
                <th className="px-1.5 py-1 text-right font-normal">Annualised</th>
                <th className="px-2 py-1 text-right font-normal">OI</th>
              </tr>
            </thead>
            <tbody>
              {all.map((p) => (
                <tr key={p.instrumentId}
                  onClick={() => {
                    updateParams({ selected: p.instrumentId });
                    setChannel(channel, p.instrumentId);
                  }}
                  className={`cursor-pointer border-t border-line/60 ${p.instrumentId === selected ? "bg-white/[0.05]" : "hover:bg-white/[0.02]"}`}>
                  <td className="px-2 py-1">
                    <span className="flex items-center gap-1.5"><VenueLogo venue={p.venue} size={12} />{p.label}<span className="text-[10.5px] text-faint">{VENUE_LABEL[p.venue]}</span></span>
                  </td>
                  <td className="num px-1.5 py-1 text-right text-muted">{p.days.toFixed(p.days < 10 ? 1 : 0)}</td>
                  <td className="num px-1.5 py-1 text-right">{fmtPrice(p.price)}</td>
                  <td className={`num px-1.5 py-1 text-right ${dirClass(p.basis)}`}>{fmtPct(p.basis, 3)}</td>
                  <td className={`num px-1.5 py-1 text-right font-medium ${dirClass(p.annualised)}`}>{fmtPct(p.annualised, 2)}</td>
                  <td className="num px-2 py-1 text-right text-muted">{fmtUsd(p.openInterest)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
