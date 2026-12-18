"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import type { PanelProps } from "@/core/panels";
import type { AssetClass, ContractKind, Instrument, MarketTicker, Venue } from "@/core/types";
import { useWorkspace, type LinkChannel } from "@/core/workspace";
import { useLiveTickers, useTickers, useTickerSnapshot } from "@/data/live/tickers";
import { AssetLogo, VENUE_LABEL, VenueLogo } from "@/data/logos";
import { ChannelDot, Toolbar } from "../common/PanelToolbar";
import { Chip, SortHeader, dirClass, fmtPct, fmtPrice, fmtUsd, fundingNorm } from "../market-watch/shared";
import { LogoLoader } from "@/shell/LogoLoader";

type SortKey = "market" | "venue" | "last" | "chg" | "vol" | "oi" | "funding" | "basis";
const VENUES: Venue[] = ["binance", "bybit", "okx", "hyperliquid", "bitget", "gate", "deribit"];
const CLASSES: { id: AssetClass | "all"; label: string }[] = [
  { id: "all", label: "All" },
  { id: "crypto", label: "Crypto" },
  { id: "us-stock", label: "Stocks" },
  { id: "commodity", label: "Commodities" },
  { id: "fx", label: "FX" },
];
const KINDS: { id: ContractKind | "all"; label: string }[] = [
  { id: "perp", label: "Perps" },
  { id: "future", label: "Dated" },
  { id: "all", label: "All" },
];

export interface ScreenerParams {
  channel?: LinkChannel;
  venues?: Venue[];
  assetClass?: AssetClass | "all";
  kind?: ContractKind | "all";
  minVol?: number;
  q?: string;
  sort?: { key: SortKey; dir: 1 | -1 };
  fundingMode?: "8h" | "apr";
}

const ROW_H = 28;
const MIN_VOLS = [0, 1e5, 1e6, 1e7, 1e8];

/** Perp premium (mark/index − 1) or dated future annualised basis vs index. */
function basisOf(i: Instrument, t?: MarketTicker) {
  if (!t?.index || !(t.mark ?? t.last)) return undefined;
  const b = (t.mark ?? t.last) / t.index - 1;
  if (i.kind === "future" && i.expiry) {
    const days = (i.expiry - Date.now()) / 86_400_000;
    return days > 1 ? b * (365 / days) : undefined;
  }
  return b;
}

export default function ScreenerPanel({ params, updateParams }: PanelProps<ScreenerParams>) {
  const channel = params.channel ?? "terra";
  const venues = params.venues ?? VENUES;
  const cls = params.assetClass ?? "all";
  const kind = params.kind ?? "perp";
  const minVol = params.minVol ?? 0;
  const sort = useMemo(() => params.sort ?? { key: "vol" as SortKey, dir: -1 as const }, [params.sort]);
  const fMode = params.fundingMode ?? "8h";
  const [q, setQ] = useState(params.q ?? "");

  useTickerSnapshot();
  const instruments = useWorkspace((s) => s.instruments);
  const selected = useWorkspace((s) => s.channels[channel]);
  const setChannel = useWorkspace((s) => s.setChannelInstrument);
  const ticks = useTickers((s) => s.byId);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    const words = s.split(/\s+/).filter(Boolean);
    return Object.values(instruments).filter((i) => {
      if (kind !== "all" && i.kind !== kind) return false;
      if (cls !== "all" && i.assetClass !== cls) return false;
      if (!venues.includes(i.venue)) return false;
      if (minVol && (ticks[i.id]?.volume24h ?? 0) < minVol) return false;
      if (words.length) {
        const hay = `${i.base} ${i.venueSymbol} ${i.name ?? ""} ${(i.aliases ?? []).join(" ")} ${i.venue}`.toLowerCase();
        if (!words.every((w) => hay.includes(w))) return false;
      }
      return true;
    });
    // ticks only matter for the volume filter; re-filtering on each tick is fine (cheap) but avoid when unused.
  }, [instruments, kind, cls, venues, q, minVol, minVol ? ticks : null]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo(() => {
    const val = (i: Instrument): number | string => {
      const t = ticks[i.id];
      switch (sort.key) {
        case "market": return i.base;
        case "venue": return i.venue;
        case "last": return t?.last ?? -Infinity;
        case "chg": return t?.change24h ?? -Infinity;
        case "vol": return t?.volume24h ?? -Infinity;
        case "oi": return t?.openInterest ?? -Infinity;
        case "funding": return fundingNorm(t?.funding, t?.fundingIntervalH) ?? -Infinity;
        case "basis": return basisOf(i, t) ?? -Infinity;
      }
    };
    return [...filtered].sort((a, b) => {
      const x = val(a), y = val(b);
      if (typeof x === "string") return x.localeCompare(y as string) * sort.dir;
      if (x === -Infinity && y !== -Infinity) return 1; // unknowns last in either direction
      if (y === -Infinity && x !== -Infinity) return -1;
      return ((x as number) - (y as number)) * sort.dir;
    });
  }, [filtered, ticks, sort]);

  // Virtualisation: render only the rows in view (+ overscan).
  const scroller = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, h: 600 });
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setView({ top: el.scrollTop, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const first = Math.max(0, Math.floor(view.top / ROW_H) - 8);
  const last = Math.min(rows.length, Math.ceil((view.top + view.h) / ROW_H) + 8);
  const visible = rows.slice(first, last);

  // Live sockets for the rows in view only (capped), debounced while scrolling.
  const [liveIds, setLiveIds] = useState<string[]>([]);
  const visKey = rows.slice(Math.floor(view.top / ROW_H), Math.ceil((view.top + view.h) / ROW_H)).slice(0, 40).map((i) => i.id).join(",");
  useEffect(() => {
    const t = setTimeout(() => setLiveIds(visKey ? visKey.split(",") : []), 600);
    return () => clearTimeout(t);
  }, [visKey]);
  useLiveTickers(liveIds);

  const onSort = (key: SortKey) =>
    updateParams({ sort: { key, dir: sort.key === key ? ((-sort.dir) as 1 | -1) : key === "market" || key === "venue" ? 1 : -1 } });
  const toggleVenue = (v: Venue) => {
    const next = venues.includes(v) ? venues.filter((x) => x !== v) : [...venues, v];
    updateParams({ venues: next.length ? next : VENUES });
  };

  const cols = "grid-cols-[minmax(150px,1.6fr)_90px_minmax(80px,1fr)_70px_80px_80px_86px_76px]";

  return (
    <div className="flex h-full flex-col text-[12.5px]">
      <Toolbar>
        <ChannelDot channel={channel} onChange={(c) => updateParams({ channel: c })} />
        <div className="flex h-6 items-center gap-1 rounded-md border border-line px-1.5">
          <Search size={12} className="text-faint" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onBlur={() => updateParams({ q })}
            placeholder="Filter: btc, nvidia, gold…"
            className="w-36 bg-transparent text-[12px] outline-none placeholder:text-faint"
          />
        </div>
        <div className="mx-1 h-4 w-px bg-line" />
        {KINDS.map((k) => (
          <Chip key={k.id} on={kind === k.id} onClick={() => updateParams({ kind: k.id })}>{k.label}</Chip>
        ))}
        <div className="mx-1 h-4 w-px bg-line" />
        {CLASSES.map((c) => (
          <Chip key={c.id} on={cls === c.id} onClick={() => updateParams({ assetClass: c.id })}>{c.label}</Chip>
        ))}
        <span className="num ml-auto pr-1 text-[11px] text-faint">{rows.length.toLocaleString()} markets</span>
      </Toolbar>
      <div className="flex h-8 shrink-0 items-center gap-0.5 overflow-x-auto border-b border-line px-1.5">
        {VENUES.map((v) => (
          <Chip key={v} on={venues.includes(v)} onClick={() => toggleVenue(v)} title={`Toggle ${VENUE_LABEL[v]}`}>
            <VenueLogo venue={v} size={12} />
            {VENUE_LABEL[v]}
          </Chip>
        ))}
        <div className="mx-1 h-4 w-px bg-line" />
        <span className="text-[11px] text-faint">Min vol</span>
        {MIN_VOLS.map((m) => (
          <Chip key={m} on={minVol === m} onClick={() => updateParams({ minVol: m })}>{m ? fmtUsd(m) : "Any"}</Chip>
        ))}
        <div className="mx-1 h-4 w-px bg-line" />
        <Chip on={fMode === "8h"} onClick={() => updateParams({ fundingMode: "8h" })}>Funding 8h</Chip>
        <Chip on={fMode === "apr"} onClick={() => updateParams({ fundingMode: "apr" })}>APR</Chip>
      </div>

      <div className={`grid shrink-0 ${cols} gap-2 border-b border-line px-2 py-1 text-[11px]`}>
        <SortHeader k="market" label="Market" sort={sort} onSort={onSort} align="left" />
        <SortHeader k="venue" label="Venue" sort={sort} onSort={onSort} align="left" />
        <SortHeader k="last" label="Price" sort={sort} onSort={onSort} />
        <SortHeader k="chg" label="24h" sort={sort} onSort={onSort} />
        <SortHeader k="vol" label="Volume" sort={sort} onSort={onSort} />
        <SortHeader k="oi" label="Open int." sort={sort} onSort={onSort} />
        <SortHeader k="funding" label={fMode === "8h" ? "Funding 8h" : "Funding APR"} sort={sort} onSort={onSort} />
        <SortHeader k="basis" label={kind === "future" ? "Basis ann." : "Premium"} sort={sort} onSort={onSort} />
      </div>

      <div ref={scroller} className="min-h-0 flex-1 overflow-auto" onScroll={(e) => setView({ top: e.currentTarget.scrollTop, h: e.currentTarget.clientHeight })}>
        {!Object.keys(instruments).length && <LogoLoader label="Loading markets" />}
        <div style={{ height: rows.length * ROW_H, position: "relative" }}>
          {visible.map((i, k) => {
            const t = ticks[i.id];
            const f = fundingNorm(t?.funding, t?.fundingIntervalH, fMode);
            const basis = basisOf(i, t);
            return (
              <div
                key={i.id}
                onClick={() => setChannel(channel, i.id)}
                style={{ position: "absolute", top: (first + k) * ROW_H, left: 0, right: 0, height: ROW_H }}
                className={`grid ${cols} cursor-pointer items-center gap-2 border-b border-line/50 px-2 hover:bg-white/[0.03] ${selected === i.id ? "bg-white/[0.05]" : ""}`}
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <AssetLogo inst={i} size={16} />
                  <span className="truncate font-medium">{i.kind === "perp" ? i.base : i.label}</span>
                  {i.name && <span className="hidden truncate text-[11px] text-faint xl:inline">{i.name}</span>}
                  {i.assetClass === "us-stock" && <span className="rounded bg-violet/15 px-1 text-[9px] font-semibold text-violet">STOCK</span>}
                  {i.assetClass === "commodity" && <span className="rounded bg-amber/15 px-1 text-[9px] font-semibold text-amber">CMDTY</span>}
                </div>
                <div className="flex min-w-0 items-center gap-1 text-[11.5px] text-muted">
                  <VenueLogo venue={i.venue} size={12} />
                  <span className="truncate">{i.dex ?? VENUE_LABEL[i.venue]}{i.quote !== "USDT" && i.venue !== "hyperliquid" ? ` ${i.quote}` : ""}</span>
                </div>
                <span className="num text-right">{fmtPrice(t?.last, i.pricePrecision)}</span>
                <span className={`num text-right ${dirClass(t?.change24h)}`}>{fmtPct(t?.change24h)}</span>
                <span className="num text-right text-muted">{fmtUsd(t?.volume24h)}</span>
                <span className="num text-right text-muted">{fmtUsd(t?.openInterest)}</span>
                <span className={`num text-right ${dirClass(f)}`}>{fmtPct(f, fMode === "8h" ? 4 : 1)}</span>
                <span className={`num text-right ${dirClass(basis)}`}>{fmtPct(basis, kind === "future" ? 1 : 3)}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
