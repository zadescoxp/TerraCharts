"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Star } from "lucide-react";
import type { PanelProps } from "@/core/panels";
import type { Instrument, MarketTicker } from "@/core/types";
import { useWorkspace, type LinkChannel } from "@/core/workspace";
import { useLiveTickers, useTickers, useTickerSnapshot } from "@/data/live/tickers";
import { AssetLogo, VENUE_LABEL } from "@/data/logos";
import { usePalette } from "@/shell/palette";
import { ChannelDot, Toolbar } from "../common/PanelToolbar";
import { Chip, SortHeader, Sparkline, dirClass, fmtPct, fmtPrice, fmtUsd, toggleFav, setFavs, getFavs, useFavs, useJson } from "./shared";
import { LogoLoader } from "@/shell/LogoLoader";

export type WatchTab = "watchlist" | "crypto" | "stocks" | "commodities";
type SortKey = "name" | "last" | "chg" | "vol";

export interface MarketWatchParams {
  channel?: LinkChannel;
  tab?: WatchTab;
  sort?: { key: SortKey; dir: 1 | -1 };
}

const TABS: { id: WatchTab; label: string }[] = [
  { id: "watchlist", label: "Watch" },
  { id: "crypto", label: "Crypto" },
  { id: "stocks", label: "Stocks" },
  { id: "commodities", label: "Cmdty" },
];

/** Top markets of one asset class: the highest-volume perp per underlying. */
function topByClass(all: Instrument[], ticks: Record<string, MarketTicker>, cls: Instrument["assetClass"], n = 40) {
  const best = new Map<string, { i: Instrument; v: number }>();
  for (const i of all) {
    if (i.kind !== "perp" || i.assetClass !== cls) continue;
    const v = ticks[i.id]?.volume24h ?? 0;
    const cur = best.get(i.base);
    if (!cur || v > cur.v) best.set(i.base, { i, v });
  }
  return [...best.values()].sort((a, b) => b.v - a.v).slice(0, n).map((x) => x.i);
}

export default function MarketWatchPanel({ params, updateParams }: PanelProps<MarketWatchParams>) {
  const channel = params.channel ?? "terra";
  const tab = params.tab ?? "watchlist";
  const sort = useMemo(() => params.sort ?? { key: tab === "watchlist" ? ("name" as SortKey) : "vol", dir: -1 as const }, [params.sort, tab]);

  useTickerSnapshot();
  const instruments = useWorkspace((s) => s.instruments);
  const selected = useWorkspace((s) => s.channels[channel]);
  const setChannel = useWorkspace((s) => s.setChannelInstrument);
  const ticks = useTickers((s) => s.byId);
  const favs = useFavs();
  const pick = usePalette((s) => s.pickInstrument);

  const all = useMemo(() => Object.values(instruments), [instruments]);
  // Recompute class lists only when the snapshot changes, not on every live tick.
  const snapshotAt = useTickers((s) => s.snapshotAt);
  const rows = useMemo(() => {
    if (tab === "watchlist") return favs.map((id) => instruments[id]).filter(Boolean);
    const cls = tab === "crypto" ? "crypto" : tab === "stocks" ? "us-stock" : "commodity";
    return topByClass(all, useTickers.getState().byId, cls);
  }, [tab, favs, instruments, all, snapshotAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const sorted = useMemo(() => {
    if (tab === "watchlist" && sort.key === "name") return rows; // keep the user's order
    const val = (i: Instrument) => {
      const t = ticks[i.id];
      switch (sort.key) {
        case "name": return i.base;
        case "last": return t?.last ?? 0;
        case "chg": return t?.change24h ?? -Infinity;
        case "vol": return t?.volume24h ?? 0;
      }
    };
    return [...rows].sort((a, b) => {
      const x = val(a), y = val(b);
      return (typeof x === "string" ? x.localeCompare(y as string) : (x as number) - (y as number)) * sort.dir;
    });
  }, [rows, ticks, sort, tab]);

  const ids = useMemo(() => sorted.map((i) => i.id), [sorted]);
  useLiveTickers(ids);

  // Sparklines: 48 × 1h closes from the cached candle backfill, refreshed every 5 min.
  const sparkUrl = ids.length ? `/api/markets/sparklines?res=1h&limit=48&ids=${encodeURIComponent([...ids].sort().join(","))}` : null;
  const spark = useJson<Record<string, number[]>>(sparkUrl, 300_000);

  const onSort = (key: SortKey) =>
    updateParams({ sort: { key, dir: sort.key === key ? ((-sort.dir) as 1 | -1) : key === "name" ? 1 : -1 } });

  const [width, setWidth] = useState(400);
  const narrow = width < 440;
  const box = useRef<HTMLDivElement>(null); // a hidden tab is not in the document yet
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => e.contentRect.width && setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={box} className="flex h-full flex-col text-[12.5px]">
      <Toolbar>
        <ChannelDot channel={channel} onChange={(c) => updateParams({ channel: c })} />
        <div className="flex min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]">
          {TABS.map((t) => (
            <Chip key={t.id} on={tab === t.id} onClick={() => updateParams({ tab: t.id, sort: undefined })}>
              {t.id === "watchlist" && <Star size={11} className={tab === t.id ? "fill-amber text-amber" : ""} />}
              {t.label}
            </Chip>
          ))}
        </div>
        {tab === "watchlist" && (
          <button
            title="Add market to watchlist"
            onClick={() => pick((i) => !getFavs().includes(i.id) && setFavs([...getFavs(), i.id]), ["perp", "future"])}
            className="ml-auto flex size-6 items-center justify-center rounded-md text-muted hover:bg-white/5 hover:text-text"
          >
            <Plus size={14} />
          </button>
        )}
      </Toolbar>

      <div className="grid shrink-0 grid-cols-[1fr_auto] border-b border-line px-2 py-1 text-[11px]">
        <SortHeader k="name" label="Market" sort={sort} onSort={onSort} align="left" />
        <div className={`flex items-center ${narrow ? "gap-2" : "gap-3"}`}>
          {width >= 270 && <span className={`${narrow ? "w-12" : "w-16"} text-right text-faint`}>48h</span>}
          <SortHeader k="last" label="Last" sort={sort} onSort={onSort} className={narrow ? "w-[72px]" : "w-20"} />
          <SortHeader k="chg" label="24h" sort={sort} onSort={onSort} className="w-14" />
          {!narrow && <SortHeader k="vol" label="Vol" sort={sort} onSort={onSort} className="w-14" />}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {!all.length && <LogoLoader label="Loading markets" />}
        {all.length > 0 && !sorted.length && (
          <div className="p-4 text-xs text-faint">{tab === "watchlist" ? "Your watchlist is empty — press + to add markets." : "No markets."}</div>
        )}
        {sorted.map((i) => {
          const t = ticks[i.id];
          const fav = favs.includes(i.id);
          const line = spark.data?.[i.id] ?? [];
          const live = t?.last && line.length ? [...line.slice(0, -1), t.last] : line;
          return (
            <div
              key={i.id}
              onClick={() => setChannel(channel, i.id)}
              className={`group mx-1 grid h-10 phone:h-13 cursor-pointer grid-cols-[1fr_auto] items-center rounded-lg px-1 hover:bg-white/[0.04] ${selected === i.id ? "bg-terra-soft hover:bg-terra-soft" : ""}`}
            >
              <div className="flex min-w-0 items-center gap-2">
                <button
                  title={fav ? "Remove from watchlist" : "Add to watchlist"}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleFav(i.id);
                  }}
                  className={`${fav ? "text-amber" : "text-faint opacity-0 group-hover:opacity-100 phone:opacity-100"} -ml-0.5 phone:p-2 phone:-m-1`}
                >
                  <Star size={11} className={fav ? "fill-amber" : ""} />
                </button>
                <AssetLogo inst={i} size={18} />
                <div className="min-w-0 leading-tight">
                  <div className="flex items-center gap-1 truncate font-medium">
                    {i.base}
                    {i.kind === "future" && <span className="text-[10.5px] text-muted">{i.label.split(" ")[1]}</span>}
                    {i.assetClass === "us-stock" && <span className="rounded bg-violet/15 px-1 text-[9px] font-semibold text-violet">STOCK</span>}
                  </div>
                  <div className="truncate text-[10.5px] text-faint">
                    {VENUE_LABEL[i.venue]}
                    {i.dex ? ` · ${i.dex}` : ""}
                    {i.name && !narrow ? ` · ${i.name}` : ""}
                  </div>
                </div>
              </div>
              <div className={`num flex items-center ${narrow ? "gap-2" : "gap-3"}`}>
                {width >= 270 && (
                  <span className={narrow ? "w-12" : "w-16"}>
                    <Sparkline data={live} width={narrow ? 48 : 64} />
                  </span>
                )}
                <span className={`${narrow ? "w-[72px]" : "w-20"} text-right`}>{fmtPrice(t?.last, i.pricePrecision)}</span>
                <span className={`w-14 text-right ${dirClass(t?.change24h)}`}>{fmtPct(t?.change24h)}</span>
                {!narrow && <span className="w-14 text-right text-muted">{fmtUsd(t?.volume24h)}</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
