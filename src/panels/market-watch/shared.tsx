"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useEntitlements } from "@/core/entitlements";
import { prefsApi } from "@/auth/client";
import type { BackfillResponse, SeriesPoint, Venue } from "@/core/types";
import { LogoLoader } from "@/shell/LogoLoader";

/** Shared helpers for the markets panels (market watch, screener, funding, basis, OI). */

// ---------------------------------------------------------------- formatting

export function fmtPrice(v: number | undefined, precision?: number) {
  if (v === undefined || !Number.isFinite(v)) return "—";
  const p = precision ?? (v >= 1000 ? 1 : v >= 10 ? 2 : v >= 1 ? 3 : v >= 0.01 ? 4 : 6);
  return v.toLocaleString("en-US", { minimumFractionDigits: Math.min(p, 8), maximumFractionDigits: Math.min(p, 8) });
}

export function fmtUsd(v: number | undefined) {
  if (v === undefined || !Number.isFinite(v) || v === 0) return "—";
  const a = Math.abs(v);
  if (a >= 1e12) return `$${(v / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `$${(v / 1e3).toFixed(0)}K`;
  return `$${v.toFixed(0)}`;
}

export function fmtPct(v: number | undefined, digits = 2, sign = true) {
  if (v === undefined || !Number.isFinite(v)) return "—";
  return `${sign && v > 0 ? "+" : ""}${(v * 100).toFixed(digits)}%`;
}

/** Funding normalised to an 8h rate, or annualised. */
export function fundingNorm(rate: number | undefined, intervalH = 8, mode: "8h" | "apr" = "8h") {
  if (rate === undefined || !Number.isFinite(rate)) return undefined;
  const perHour = rate / (intervalH || 8);
  return mode === "8h" ? perHour * 8 : perHour * 24 * 365;
}

export const dirClass = (v: number | undefined) => (v === undefined || v === 0 ? "text-muted" : v > 0 ? "text-up" : "text-down");

export const VENUE_COLOR: Record<Venue, string> = {
  binance: "#f0b90b", bybit: "#f7a600", okx: "#c9cbd1", deribit: "#2ad4c4", hyperliquid: "#97fce4", bitget: "#1fc7d4", gate: "#2354e6",
};

// ---------------------------------------------------------------- data

/** Fetch JSON with abort on change; returns { data, error, loading }. */
export function useJson<T>(url: string | null, refreshMs?: number) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: !!url });
  useEffect(() => {
    if (!url) return;
    let alive = true;
    const ctl = new AbortController();
    const load = async (first: boolean) => {
      if (first) setState((s) => ({ ...s, loading: true, error: undefined }));
      try {
        const r = await fetch(url, { signal: ctl.signal });
        const j = await r.json();
        if (!alive) return;
        if (!r.ok) setState((s) => ({ ...s, loading: false, error: j.error ?? r.statusText }));
        else setState({ data: j as T, loading: false });
      } catch (e) {
        if (alive && (e as Error).name !== "AbortError") setState((s) => ({ ...s, loading: false, error: (e as Error).message }));
      }
    };
    void load(true);
    const t = refreshMs ? setInterval(() => document.visibilityState === "visible" && load(false), refreshMs) : undefined;
    return () => {
      alive = false;
      ctl.abort();
      clearInterval(t);
    };
  }, [url, refreshMs]);
  return state;
}

export type Backfill = BackfillResponse<SeriesPoint>;

/** A clock that ticks every `ms` (keeps render pure: no Date.now() in render). */
export function useNow(ms = 15_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

// ---------------------------------------------------------------- favourites (local)

const FAV_KEY = "terra:watchlist:v1";
const DEFAULT_FAVS = [
  "binance:perp:BTCUSDT", "binance:perp:ETHUSDT", "binance:perp:SOLUSDT", "hyperliquid:perp:HYPE",
  "hyperliquid:perp:xyz:NVDA", "binance:perp:TSLAUSDT", "binance:perp:XAUUSDT", "bybit:perp:XRPUSDT",
];
const favListeners = new Set<() => void>();

const PREF = "markets.watchlist";
const account = () => useEntitlements.getState().user?.id;
const storageKey = (id?: string) => id ? `${FAV_KEY}:${id}` : FAV_KEY;
const session = (id: string) => ({ headers: { "X-Terra-User": id } });
const valid = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

export function getFavs(): string[] {
  if (typeof window === "undefined") return DEFAULT_FAVS;
  try {
    const value = JSON.parse(localStorage.getItem(storageKey(account())) ?? "null");
    return valid(value) ? value : DEFAULT_FAVS;
  } catch {
    return DEFAULT_FAVS;
  }
}

function setLocalFavs(ids: string[]) {
  localStorage.setItem(storageKey(account()), JSON.stringify(ids));
  favListeners.forEach((l) => l());
}

// Serialize edits so a slower response cannot overwrite a more recent list.
let writes = Promise.resolve();
let revision = 0;
export function setFavs(ids: string[]) {
  revision++;
  setLocalFavs(ids);
  const id = account();
  if (!id) return;
  writes = writes.then(async () => {
    if (id === account()) await prefsApi.put(PREF, ids, session(id));
  }).catch(() => {});
}

async function pullFavs(id: string) {
  const before = revision;
  await writes;
  const pref = await prefsApi.get<string[]>(PREF, session(id)).catch(() => null);
  if (account() === id && revision === before && valid(pref?.value)) setLocalFavs(pref.value);
}

export function toggleFav(id: string) {
  const f = getFavs();
  setFavs(f.includes(id) ? f.filter((x) => x !== id) : [...f, id]);
}

export function useFavs() {
  const userId = useEntitlements((s) => s.user?.id);
  const [favs, set] = useState<string[]>(DEFAULT_FAVS);
  useEffect(() => {
    const l = () => set(getFavs());
    l();
    if (userId) void pullFavs(userId);
    favListeners.add(l);
    window.addEventListener("storage", l);
    return () => {
      favListeners.delete(l);
      window.removeEventListener("storage", l);
    };
  }, [userId]);
  return favs;
}

// ---------------------------------------------------------------- sparkline

export function Sparkline({ data, width = 64, height = 20 }: { data: number[]; width?: number; height?: number }) {
  if (data.length < 2) return <span style={{ width, height }} className="inline-block" />;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = max - min || 1;
  const pts = data.map((v, i) => `${((i / (data.length - 1)) * width).toFixed(1)},${(height - 1 - ((v - min) / span) * (height - 2)).toFixed(1)}`);
  const up = data[data.length - 1] >= data[0];
  const c = up ? "var(--color-up)" : "var(--color-down)";
  return (
    <svg width={width} height={height} className="block shrink-0" aria-hidden>
      <polyline points={pts.join(" ")} fill="none" stroke={c} strokeWidth={1.2} strokeLinejoin="round" />
    </svg>
  );
}

// ---------------------------------------------------------------- series chart

export interface ChartSeries {
  id: string;
  label: string;
  color: string;
  data: SeriesPoint[];
  /** Draw as bars from zero (funding) instead of a line. */
  bars?: boolean;
  area?: boolean;
  dashed?: boolean;
}

/**
 * Small dependency-free SVG time-series chart: multiple series, zero line,
 * y-axis labels, time axis and a hover crosshair with values per series.
 */
export function SeriesChart({
  series,
  format = (v) => v.toFixed(2),
  height,
  emptyText = "No history",
  loading,
}: {
  series: ChartSeries[];
  format?: (v: number) => string;
  height?: number;
  emptyText?: string;
  loading?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 400, h: height ?? 200 });
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: height ?? e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [height]);

  const { x0, x1, y0, y1, times } = useMemo(() => {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const ts = new Set<number>();
    for (const s of series)
      for (const p of s.data) {
        if (!Number.isFinite(p.value)) continue;
        x0 = Math.min(x0, p.time); x1 = Math.max(x1, p.time);
        y0 = Math.min(y0, p.value); y1 = Math.max(y1, p.value);
        ts.add(p.time);
      }
    if (series.some((s) => s.bars)) { y0 = Math.min(0, y0); y1 = Math.max(0, y1); }
    const pad = (y1 - y0) * 0.08 || Math.abs(y1) * 0.05 || 1;
    return { x0, x1, y0: y0 - pad, y1: y1 + pad, times: [...ts].sort((a, b) => a - b) };
  }, [series]);

  const L = 4, R = 58, T = 8, B = 18;
  const W = Math.max(50, size.w), H = Math.max(60, size.h);
  const empty = !Number.isFinite(x0) || times.length < 1;
  const sx = (t: number) => L + ((t - x0) / (x1 - x0 || 1)) * (W - L - R);
  const sy = (v: number) => T + (1 - (v - y0) / (y1 - y0 || 1)) * (H - T - B);

  const yTicks = empty ? [] : Array.from({ length: 5 }, (_, i) => y0 + ((y1 - y0) * i) / 4);
  const xTicks = empty ? [] : Array.from({ length: 5 }, (_, i) => x0 + ((x1 - x0) * i) / 4);
  const span = x1 - x0;
  const fmtT = (t: number) => {
    const d = new Date(t);
    return span > 3 * 86_400_000
      ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" })
      : d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
  };

  const onMove = (e: React.MouseEvent) => {
    if (empty) return;
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    const t = x0 + ((e.clientX - r.left - L) / (W - L - R)) * (x1 - x0);
    let best = times[0];
    for (const x of times) if (Math.abs(x - t) < Math.abs(best - t)) best = x;
    setHover(best);
  };

  const barW = (s: ChartSeries) => Math.max(1, ((W - L - R) / Math.max(1, s.data.length)) * 0.7);

  return (
    <div ref={ref} className="relative h-full w-full" style={height ? { height } : undefined}>
      {empty && loading ? (
        <LogoLoader label="Loading history" />
      ) : empty ? (
        <div className="flex h-full items-center justify-center text-xs text-faint">{emptyText}</div>
      ) : (
        <svg width={W} height={H} onMouseMove={onMove} onMouseLeave={() => setHover(null)} className="block select-none">
          {yTicks.map((v, i) => (
            <g key={i}>
              <line x1={L} x2={W - R} y1={sy(v)} y2={sy(v)} stroke="var(--color-line)" />
              <text x={W - R + 6} y={sy(v) + 3.5} fontSize={10} fill="var(--color-faint)" className="num">{format(v)}</text>
            </g>
          ))}
          {y0 < 0 && y1 > 0 && <line x1={L} x2={W - R} y1={sy(0)} y2={sy(0)} stroke="var(--color-line-strong)" />}
          {xTicks.map((t, i) => (
            <text key={i} x={Math.min(W - R - 20, Math.max(L + 18, sx(t)))} y={H - 4} fontSize={10} fill="var(--color-faint)" textAnchor="middle">{fmtT(t)}</text>
          ))}
          {series.map((s) =>
            s.bars ? (
              <g key={s.id}>
                {s.data.map((p) => (
                  <rect key={p.time} x={sx(p.time) - barW(s) / 2} width={barW(s)} y={Math.min(sy(0), sy(p.value))} height={Math.max(0.5, Math.abs(sy(p.value) - sy(0)))}
                    fill={p.value >= 0 ? "var(--color-up)" : "var(--color-down)"} opacity={0.75} />
                ))}
              </g>
            ) : (
              <g key={s.id}>
                {s.area && s.data.length > 1 && (
                  <path d={`M${sx(s.data[0].time)},${sy(Math.max(y0, 0))} ${s.data.map((p) => `L${sx(p.time)},${sy(p.value)}`).join(" ")} L${sx(s.data.at(-1)!.time)},${sy(Math.max(y0, 0))} Z`} fill={s.color} opacity={0.12} />
                )}
                <polyline points={s.data.map((p) => `${sx(p.time)},${sy(p.value)}`).join(" ")} fill="none" stroke={s.color} strokeWidth={1.4} strokeDasharray={s.dashed ? "3 3" : undefined} strokeLinejoin="round" />
              </g>
            ),
          )}
          {hover !== null && (
            <line x1={sx(hover)} x2={sx(hover)} y1={T} y2={H - B} stroke="var(--color-line-strong)" />
          )}
        </svg>
      )}
      {hover !== null && !empty && (
        <div className="pointer-events-none absolute top-1 rounded-md border border-line bg-overlay/95 px-2 py-1 text-[11px] shadow-lg" style={{ left: Math.min(W - 170, Math.max(4, sx(hover) + 8)) }}>
          <div className="mb-0.5 text-faint">{new Date(hover).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })}</div>
          {series.map((s) => {
            const p = nearest(s.data, hover);
            return p ? (
              <div key={s.id} className="flex items-center gap-1.5">
                <span className="size-1.5 rounded-full" style={{ background: s.color }} />
                <span className="text-muted">{s.label}</span>
                <span className="num ml-auto pl-3">{format(p.value)}</span>
              </div>
            ) : null;
          })}
        </div>
      )}
    </div>
  );
}

function nearest(data: SeriesPoint[], t: number) {
  if (!data.length) return undefined;
  let lo = 0, hi = data.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (data[mid].time < t) lo = mid + 1;
    else hi = mid;
  }
  const a = data[Math.max(0, lo - 1)], b = data[lo];
  return Math.abs(a.time - t) < Math.abs(b.time - t) ? a : b;
}

// ---------------------------------------------------------------- small UI

export function SortHeader<K extends string>({
  k, label, sort, onSort, className = "", align = "right",
}: {
  k: K; label: string; sort: { key: K; dir: 1 | -1 }; onSort: (k: K) => void; className?: string; align?: "left" | "right";
}) {
  const active = sort.key === k;
  return (
    <button onClick={() => onSort(k)} className={`flex items-center gap-0.5 ${align === "right" ? "justify-end" : ""} ${active ? "text-text" : "text-faint hover:text-muted"} ${className}`}>
      {label}
      <span className="w-2 text-[9px]">{active ? (sort.dir === 1 ? "▲" : "▼") : ""}</span>
    </button>
  );
}

export function Chip({ on, onClick, children, title }: { on: boolean; onClick: () => void; children: React.ReactNode; title?: string }) {
  return (
    <button title={title} onClick={onClick}
      className={`flex h-6 items-center gap-1 rounded-md border px-1.5 text-[11.5px] ${on ? "border-line-strong bg-white/8 text-text" : "border-transparent text-muted hover:text-text"}`}>
      {children}
    </button>
  );
}

/** Pick an underlying (BTC, ETH, NVDA…) with quick chips + free text. */
export function BasePicker({ value, onChange, quick = ["BTC", "ETH", "SOL", "XRP", "HYPE"] }: { value: string; onChange: (b: string) => void; quick?: string[] }) {
  const [text, setText] = useState("");
  return (
    <div className="flex items-center gap-0.5">
      {quick.map((b) => (
        <Chip key={b} on={b === value} onClick={() => onChange(b)}>{b}</Chip>
      ))}
      <input
        value={text}
        onChange={(e) => setText(e.target.value.toUpperCase())}
        onKeyDown={(e) => {
          if (e.key === "Enter" && text.trim()) {
            onChange(text.trim());
            setText("");
          }
        }}
        placeholder={quick.includes(value) ? "Other…" : value}
        className="ml-1 h-6 w-20 rounded-md border border-line bg-transparent px-1.5 text-[11.5px] outline-none placeholder:text-faint focus:border-line-strong"
      />
    </div>
  );
}
